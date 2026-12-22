// Backend blockchain helpers for request verification, metering, and event indexing.
const { ethers } = require("ethers");

const contracts = require("./contracts.json");

const HARDHAT_OPERATOR_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const REQUEST_WINDOW_MS = 5 * 60 * 1000;
const usedNonces = new Set();

let cachedContext;

function getRpcUrl() {
  return process.env.RPC_URL || contracts.rpcUrl || "http://127.0.0.1:8545";
}

function getOperatorPrivateKey() {
  return process.env.OPERATOR_PRIVATE_KEY || HARDHAT_OPERATOR_KEY;
}

function buildGatewayMessage(payload) {
  return [
    "APIChainPay request authorization",
    `apiId:${payload.apiId}`,
    `endpoint:${payload.endpoint}`,
    `method:${payload.method}`,
    `body:${JSON.stringify(payload.body || {})}`,
    `nonce:${payload.nonce}`,
    `timestamp:${payload.timestamp}`,
  ].join("\n");
}

function contractsReady() {
  return Boolean(
    contracts.addresses &&
      Object.values(contracts.addresses).every(
        (address) => address && address !== ZERO_ADDRESS
      )
  );
}

function assertContractsReady() {
  if (!contractsReady()) {
    throw new Error(
      "Contracts are not deployed yet. Start the local chain and run `npm run dev:local` or `npm run deploy`."
    );
  }
}

async function getOnchainDeploymentStatus(provider) {
  const entries = Object.entries(contracts.addresses || {});
  const codes = await Promise.all(
    entries.map(([, address]) => provider.getCode(address))
  );
  const missingContracts = entries
    .filter(([, address], index) => !address || address === ZERO_ADDRESS || codes[index] === "0x")
    .map(([name]) => name);

  return {
    ready: missingContracts.length === 0,
    missingContracts,
  };
}

async function ensureOnchainContractsReady(provider) {
  const deployment = await getOnchainDeploymentStatus(provider);

  if (!deployment.ready) {
    throw new Error(
      "Contracts are not deployed on the connected chain. Start the local chain and run `npm run deploy` or `npm run dev:local`."
    );
  }
}

function getContext() {
  assertContractsReady();

  if (cachedContext) {
    return cachedContext;
  }

  const rpcUrl = getRpcUrl();
  const operatorPrivateKey = getOperatorPrivateKey();

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const signer = new ethers.Wallet(operatorPrivateKey, provider);

  cachedContext = {
    provider,
    signer,
    apiRegistry: new ethers.Contract(
      contracts.addresses.apiRegistry,
      contracts.abis.APIRegistry,
      provider
    ),
    escrow: new ethers.Contract(contracts.addresses.escrow, contracts.abis.Escrow, provider),
    token: new ethers.Contract(contracts.addresses.mockUSDC, contracts.abis.MockUSDC, provider),
    metering: new ethers.Contract(
      contracts.addresses.metering,
      contracts.abis.Metering,
      signer
    ),
  };

  return cachedContext;
}

function isRpcUnavailableError(error) {
  const message = String(error?.message || "").toLowerCase();

  return [
    "econnrefused",
    "failed to detect network",
    "network error",
    "missing response",
    "socket hang up",
    "timeout",
    "connect",
  ].some((fragment) => message.includes(fragment));
}

function describeGatewayError(error, action) {
  if (!error) {
    return `Unexpected failure while ${action}.`;
  }

  if (String(error.message || "").includes("Contracts are not deployed")) {
    return error.message;
  }

  if (isRpcUnavailableError(error)) {
    return `RPC unavailable while ${action}. Start the local chain with \`npm run dev:local\` or \`npm run chain\`.`;
  }

  return error.message || `Unexpected failure while ${action}.`;
}

async function getReadinessStatus() {
  const rpcUrl = getRpcUrl();
  const hasDeploymentMetadata = contractsReady();
  const readiness = {
    rpc: {
      ok: false,
      url: rpcUrl,
      message: `RPC unavailable at ${rpcUrl}. Start the local chain with \`npm run dev:local\` or \`npm run chain\`.`,
    },
    contracts: {
      ready: false,
      metadataLoaded: hasDeploymentMetadata,
      missingContracts: [],
      message: hasDeploymentMetadata
        ? "Deployment metadata is loaded."
        : "Contracts are not deployed yet. Run `npm run dev:local` or `npm run deploy` after the chain is up.",
    },
  };

  try {
    const provider = new ethers.JsonRpcProvider(rpcUrl);
    const latestBlock = await provider.getBlockNumber();
    readiness.rpc = {
      ok: true,
      url: rpcUrl,
      latestBlock,
      message: `Connected to local chain at ${rpcUrl}.`,
    };

    if (hasDeploymentMetadata) {
      const deployment = await getOnchainDeploymentStatus(provider);
      readiness.contracts.ready = deployment.ready;
      readiness.contracts.missingContracts = deployment.missingContracts;
      readiness.contracts.message = deployment.ready
        ? "Deployment metadata is loaded and contracts are deployed on the connected chain."
        : "Contracts are not deployed on the connected chain. Run `npm run deploy` after the chain is up.";
    }
  } catch (error) {
    readiness.rpc.error = error.message;
  }

  return readiness;
}

function normalizeListing(rawListing) {
  return {
    id: Number(rawListing.id),
    name: rawListing.name,
    provider: rawListing.provider,
    endpoint: rawListing.endpoint,
    documentationCID: rawListing.documentationCID,
    pricePerCall: rawListing.pricePerCall.toString(),
    active: rawListing.active,
  };
}

async function listApis() {
  try {
    const { provider, apiRegistry } = getContext();
    await ensureOnchainContractsReady(provider);
    const apiCount = Number(await apiRegistry.apiCount());
    const listings = [];

    for (let apiId = 0; apiId < apiCount; apiId += 1) {
      const listing = await apiRegistry.getAPI(apiId);
      listings.push(normalizeListing(listing));
    }

    return listings;
  } catch (error) {
    throw new Error(describeGatewayError(error, "loading API listings"));
  }
}

async function getApiBySlug(slug) {
  const listings = await listApis();
  return listings.find((listing) => listing.endpoint === slug);
}

function verifySignedPayload(user, payload, signature) {
  const recoveredAddress = ethers.verifyMessage(buildGatewayMessage(payload), signature);
  return recoveredAddress.toLowerCase() === user.toLowerCase();
}

function ensureFreshRequest(payload) {
  const timestamp = Number(payload.timestamp);

  if (!payload.nonce) {
    throw new Error("Missing request nonce");
  }

  if (!Number.isFinite(timestamp)) {
    throw new Error("Invalid request timestamp");
  }

  if (Math.abs(Date.now() - timestamp) > REQUEST_WINDOW_MS) {
    throw new Error("Signed request expired");
  }

  if (usedNonces.has(payload.nonce)) {
    throw new Error("Request nonce already used");
  }

  usedNonces.add(payload.nonce);
}

async function ensureEscrowBalance(user, fee) {
  try {
    const { provider, escrow } = getContext();
    await ensureOnchainContractsReady(provider);
    const balance = await escrow.availableBalance(user);

    if (balance < fee) {
      throw new Error("Insufficient escrow balance");
    }

    return balance;
  } catch (error) {
    throw new Error(describeGatewayError(error, "checking the escrow balance"));
  }
}

function resolveProviderUrl(api) {
  if (api.endpoint.startsWith("http://") || api.endpoint.startsWith("https://")) {
    return api.endpoint;
  }

  const providerBaseUrl =
    process.env.PROVIDER_BASE_URL ||
    `http://127.0.0.1:${process.env.BACKEND_PORT || "4000"}`;

  return `${providerBaseUrl}/provider/${api.endpoint}`;
}

async function forwardApiRequest(api, body) {
  try {
    const response = await fetch(resolveProviderUrl(api), {
      method: "POST",
      headers: {
        "content-type": "application/json",
      },
      body: JSON.stringify(body || {}),
    });

    const rawBody = await response.text();
    let parsedBody = rawBody;

    try {
      parsedBody = JSON.parse(rawBody);
    } catch (error) {
      // Plain text payloads are allowed for simple demo providers.
    }

    return {
      ok: response.ok,
      status: response.status,
      data: parsedBody,
    };
  } catch (error) {
    throw new Error(
      `Provider route error while calling ${api.endpoint}. Check PROVIDER_BASE_URL and the backend startup state. ${error.message}`
    );
  }
}

function buildRequestId(user, payload) {
  const digestSource = [
    user.toLowerCase(),
    payload.apiId,
    payload.endpoint,
    payload.nonce,
    payload.timestamp,
  ].join(":");

  return ethers.keccak256(ethers.toUtf8Bytes(digestSource));
}

async function recordUsage(user, apiId, payload) {
  try {
    const { provider, metering } = getContext();
    await ensureOnchainContractsReady(provider);
    const requestId = buildRequestId(user, payload);
    const transaction = await metering.recordCall(user, apiId, requestId);
    const receipt = await transaction.wait();

    return {
      requestId,
      txHash: transaction.hash,
      blockNumber: receipt.blockNumber,
    };
  } catch (error) {
    throw new Error(describeGatewayError(error, "recording onchain usage"));
  }
}

async function getUsageHistory(user) {
  try {
    const { provider, metering } = getContext();
    await ensureOnchainContractsReady(provider);
    const startBlock = contracts.deploymentBlock || 0;
    const latestBlock = await provider.getBlockNumber();
    const eventFilter = metering.filters.CallLogged();
    const logs = await metering.queryFilter(eventFilter, startBlock, latestBlock);
    const listings = await listApis();
    const listingMap = new Map(listings.map((listing) => [listing.id, listing]));

    return logs
      .map((log) => {
        const listing = listingMap.get(Number(log.args.apiId));
        return {
          blockNumber: log.blockNumber,
          txHash: log.transactionHash,
          user: log.args.user,
          apiId: Number(log.args.apiId),
          apiName: listing?.name || `API #${Number(log.args.apiId)}`,
          endpoint: listing?.endpoint || "unknown",
          fee: log.args.fee.toString(),
          provider: log.args.provider,
          requestId: log.args.requestId,
          timestamp: Number(log.args.timestamp),
        };
      })
      .filter((entry) => entry.user.toLowerCase() === user.toLowerCase())
      .sort((a, b) => b.blockNumber - a.blockNumber);
  } catch (error) {
    throw new Error(describeGatewayError(error, "loading usage history"));
  }
}

async function getWalletSnapshot(address) {
  try {
    const { provider, token, escrow } = getContext();
    await ensureOnchainContractsReady(provider);
    const [walletBalance, escrowBalance] = await Promise.all([
      token.balanceOf(address),
      escrow.availableBalance(address),
    ]);

    return {
      address,
      walletBalance: walletBalance.toString(),
      escrowBalance: escrowBalance.toString(),
    };
  } catch (error) {
    throw new Error(describeGatewayError(error, "loading wallet balances"));
  }
}

module.exports = {
  buildGatewayMessage,
  contractsReady,
  describeGatewayError,
  ensureEscrowBalance,
  ensureFreshRequest,
  forwardApiRequest,
  getApiBySlug,
  getReadinessStatus,
  getUsageHistory,
  getWalletSnapshot,
  listApis,
  recordUsage,
  verifySignedPayload,
};
