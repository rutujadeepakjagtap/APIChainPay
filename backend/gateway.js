// Backend blockchain helpers for request verification, metering, and event indexing.
const { ethers } = require("ethers");

const contracts = require("./contracts.json");

const HARDHAT_OPERATOR_KEY =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
const REQUEST_WINDOW_MS = 5 * 60 * 1000;
const usedNonces = new Set();

let cachedContext;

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
      "Contracts are not deployed yet. Run `npm run deploy` after starting `npx hardhat node`."
    );
  }
}

function getContext() {
  assertContractsReady();

  if (cachedContext) {
    return cachedContext;
  }

  const rpcUrl = process.env.RPC_URL || contracts.rpcUrl || "http://127.0.0.1:8545";
  const operatorPrivateKey = process.env.OPERATOR_PRIVATE_KEY || HARDHAT_OPERATOR_KEY;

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
  const { apiRegistry } = getContext();
  const apiCount = Number(await apiRegistry.apiCount());
  const listings = [];

  for (let apiId = 0; apiId < apiCount; apiId += 1) {
    const listing = await apiRegistry.getAPI(apiId);
    listings.push(normalizeListing(listing));
  }

  return listings;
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
  const { escrow } = getContext();
  const balance = await escrow.availableBalance(user);

  if (balance < fee) {
    throw new Error("Insufficient escrow balance");
  }

  return balance;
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
  const { metering } = getContext();
  const requestId = buildRequestId(user, payload);
  const transaction = await metering.recordCall(user, apiId, requestId);
  const receipt = await transaction.wait();

  return {
    requestId,
    txHash: transaction.hash,
    blockNumber: receipt.blockNumber,
  };
}

async function getUsageHistory(user) {
  const { provider, metering } = getContext();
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
}

async function getWalletSnapshot(address) {
  const { token, escrow } = getContext();
  const [walletBalance, escrowBalance] = await Promise.all([
    token.balanceOf(address),
    escrow.availableBalance(address),
  ]);

  return {
    address,
    walletBalance: walletBalance.toString(),
    escrowBalance: escrowBalance.toString(),
  };
}

module.exports = {
  buildGatewayMessage,
  contractsReady,
  ensureEscrowBalance,
  ensureFreshRequest,
  forwardApiRequest,
  getApiBySlug,
  getUsageHistory,
  getWalletSnapshot,
  listApis,
  recordUsage,
  verifySignedPayload,
};
