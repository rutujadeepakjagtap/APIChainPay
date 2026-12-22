// Main dashboard for funding escrow, calling paid APIs, and browsing usage history.
import Link from "next/link";
import { useEffect, useState } from "react";
import {
  useAccount,
  usePublicClient,
  useReadContract,
  useSignMessage,
  useWriteContract,
} from "wagmi";

import APICard from "../components/APICard";
import WalletConnect from "../components/WalletConnect";
import {
  abis,
  backendBaseUrl,
  buildGatewayMessage,
  contractAddresses,
  contractsReady,
  fetchBackendHealth,
  formatUsdLike,
  getStartupMessage,
  localChain,
  toTokenUnits,
  zeroAddress,
} from "../lib/blockchain";

export default function Dashboard() {
  const { address, isConnected } = useAccount();
  const publicClient = usePublicClient();
  const { signMessageAsync } = useSignMessage();
  const { writeContractAsync } = useWriteContract();

  const [apis, setApis] = useState([]);
  const [history, setHistory] = useState([]);
  const [mintAmount, setMintAmount] = useState("25");
  const [depositAmount, setDepositAmount] = useState("1");
  const [status, setStatus] = useState("");
  const [callingApiId, setCallingApiId] = useState(null);
  const [responses, setResponses] = useState({});

  const deployed = contractsReady();

  const { data: tokenBalanceData = 0n, refetch: refetchTokenBalance } = useReadContract({
    abi: abis.MockUSDC,
    address: contractAddresses.mockUSDC,
    functionName: "balanceOf",
    args: [address || zeroAddress],
    query: {
      enabled: Boolean(address) && deployed,
    },
  });

  const { data: escrowBalanceData = 0n, refetch: refetchEscrowBalance } = useReadContract({
    abi: abis.Escrow,
    address: contractAddresses.escrow,
    functionName: "availableBalance",
    args: [address || zeroAddress],
    query: {
      enabled: Boolean(address) && deployed,
    },
  });

  useEffect(() => {
    async function loadApis() {
      try {
        const health = await fetchBackendHealth();
        const startupMessage = getStartupMessage(health);

        if (startupMessage) {
          setApis([]);
          setStatus(startupMessage);
          return;
        }

        const response = await fetch(`${backendBaseUrl}/api/listings`);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load API marketplace.");
        }

        setApis(data.apis || []);
      } catch (error) {
        setStatus(error.message);
      }
    }

    loadApis();
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function syncWalletState() {
      try {
        const nextHistory = await fetchUsageHistory(address);

        if (!cancelled) {
          setHistory(nextHistory);
        }
      } catch (error) {
        if (!cancelled) {
          setStatus(error.message);
        }
      }
    }

    if (!address) {
      setHistory([]);
      return;
    }

    void syncWalletState();

    if (deployed) {
      void Promise.all([refetchTokenBalance(), refetchEscrowBalance()]);
    }

    return () => {
      cancelled = true;
    };
  }, [address, deployed, refetchEscrowBalance, refetchTokenBalance]);

  async function waitForTransaction(hash) {
    if (!publicClient) {
      throw new Error("Public client is not ready yet.");
    }

    await publicClient.waitForTransactionReceipt({ hash });

    if (address) {
      await Promise.all([refetchTokenBalance(), refetchEscrowBalance()]);
    }
  }

  async function handleMint() {
    if (!isConnected || !address) {
      setStatus("Connect MetaMask before minting demo tokens.");
      return;
    }

    try {
      setStatus("Approve the mint transaction in MetaMask.");
      const hash = await writeContractAsync({
        abi: abis.MockUSDC,
        address: contractAddresses.mockUSDC,
        functionName: "mint",
        args: [address, toTokenUnits(mintAmount)],
      });

      setStatus("Mint submitted. Waiting for confirmation...");
      await waitForTransaction(hash);
      setStatus(`Mint confirmed on ${localChain.name}.`);
    } catch (error) {
      setStatus(error.shortMessage || error.message);
    }
  }

  async function handleApprove() {
    if (!isConnected) {
      setStatus("Connect MetaMask before approving Escrow.");
      return;
    }

    try {
      setStatus("Approve the ERC20 allowance in MetaMask.");
      const hash = await writeContractAsync({
        abi: abis.MockUSDC,
        address: contractAddresses.mockUSDC,
        functionName: "approve",
        args: [contractAddresses.escrow, toTokenUnits(depositAmount)],
      });

      setStatus("Approval submitted. Waiting for confirmation...");
      await waitForTransaction(hash);
      setStatus("Escrow allowance confirmed.");
    } catch (error) {
      setStatus(error.shortMessage || error.message);
    }
  }

  async function handleDeposit() {
    if (!isConnected) {
      setStatus("Connect MetaMask before depositing to Escrow.");
      return;
    }

    try {
      setStatus("Approve the deposit transaction in MetaMask.");
      const hash = await writeContractAsync({
        abi: abis.Escrow,
        address: contractAddresses.escrow,
        functionName: "deposit",
        args: [toTokenUnits(depositAmount)],
      });

      setStatus("Deposit submitted. Waiting for confirmation...");
      await waitForTransaction(hash);
      setStatus("Escrow deposit confirmed.");
    } catch (error) {
      setStatus(error.shortMessage || error.message);
    }
  }

  async function handleCallApi(api, requestBody) {
    if (!isConnected || !address) {
      setStatus("Connect MetaMask before calling a paid API.");
      return;
    }

    try {
      setCallingApiId(api.id);
      setStatus(`Sign the ${api.name} payload so the gateway can verify your wallet intent.`);

      const payload = {
        apiId: api.id,
        endpoint: api.endpoint,
        method: "POST",
        body: requestBody,
        nonce:
          typeof window !== "undefined" && window.crypto?.randomUUID
            ? window.crypto.randomUUID()
            : `${Date.now()}-${api.id}`,
        timestamp: Date.now(),
      };

      const signature = await signMessageAsync({
        message: buildGatewayMessage(payload),
      });

      const response = await fetch(`${backendBaseUrl}/api/proxy/${api.endpoint}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          user: address,
          payload,
          signature,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Paid API call failed.");
      }

      setResponses((current) => ({
        ...current,
        [api.id]: data,
      }));
      setStatus(`API call settled onchain in transaction ${data.settlement.txHash}.`);

      // Give the local RPC a brief moment to expose the new event to the history query.
      await new Promise((resolve) => setTimeout(resolve, 1200));

      const nextHistory = await fetchUsageHistory(address);

      await Promise.all([
        refetchTokenBalance(),
        refetchEscrowBalance(),
      ]);
      setHistory(nextHistory);
    } catch (error) {
      setStatus(error.shortMessage || error.message);
    } finally {
      setCallingApiId(null);
    }
  }

  return (
    <main className="page-shell">
      <WalletConnect />

      <section className="panel section-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Control Center</p>
            <h1>Dashboard</h1>
          </div>
          <Link href="/" className="ghost-link">
            Back to overview
          </Link>
        </div>

        {!deployed ? (
          <p className="warning-text">
            Contracts are not deployed yet. Start the full stack with `npm run dev:local`, or run
            `npm run chain` and `npm run deploy` before refreshing this page.
          </p>
        ) : null}

        {status ? <div className="status-banner">{status}</div> : null}

        <div className="balances-grid">
          <div className="metric-card">
            <span>Wallet mUSDC</span>
            <strong>{formatUsdLike(tokenBalanceData)}</strong>
          </div>
          <div className="metric-card">
            <span>Escrow balance</span>
            <strong>{formatUsdLike(escrowBalanceData)}</strong>
          </div>
          <div className="metric-card">
            <span>Network</span>
            <strong>{localChain.name}</strong>
          </div>
        </div>

        <div className="controls-grid">
          <div className="panel inner-panel">
            <p className="eyebrow">Step 1</p>
            <h3>Mint demo tokens</h3>
            <div className="form-row">
              <input
                value={mintAmount}
                onChange={(event) => setMintAmount(event.target.value)}
                placeholder="25"
                type="number"
              />
              <button className="action-button" disabled={!deployed} onClick={handleMint}>
                Mint
              </button>
            </div>
          </div>

          <div className="panel inner-panel">
            <p className="eyebrow">Step 2</p>
            <h3>Approve and deposit</h3>
            <div className="form-row">
              <input
                value={depositAmount}
                onChange={(event) => setDepositAmount(event.target.value)}
                placeholder="1"
                type="number"
              />
              <button className="action-button secondary" disabled={!deployed} onClick={handleApprove}>
                Approve
              </button>
              <button className="action-button" disabled={!deployed} onClick={handleDeposit}>
                Deposit
              </button>
            </div>
            <p className="hint">
              Approve the Escrow contract first, then deposit the same mUSDC amount.
            </p>
          </div>
        </div>
      </section>

      <section className="panel section-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Marketplace</p>
            <h2>Registered APIs</h2>
          </div>
        </div>

        <div className="market-grid api-grid">
          {apis.map((api) => (
            <APICard
              key={api.id}
              api={api}
              loading={callingApiId === api.id}
              onCall={handleCallApi}
              response={responses[api.id]}
            />
          ))}
        </div>
      </section>

      <section className="panel section-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Indexer</p>
            <h2>Usage history</h2>
          </div>
        </div>

        {history.length === 0 ? (
          <p className="hint">
            Connect a wallet and call an API to populate the lightweight event index.
          </p>
        ) : (
          <div className="history-list">
            {history.map((item) => (
              <div className="history-row" key={item.requestId}>
                <div>
                  <strong>{item.apiName}</strong>
                  <p className="hint">
                    {item.endpoint} | {new Date(item.timestamp * 1000).toLocaleString()}
                  </p>
                </div>
                <div className="history-meta">
                  <span>{formatUsdLike(item.fee)} mUSDC</span>
                  <span className="mono">{item.txHash}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

async function fetchUsageHistory(walletAddress) {
  const health = await fetchBackendHealth();
  const startupMessage = getStartupMessage(health);

  if (startupMessage) {
    throw new Error(startupMessage);
  }

  const response = await fetch(`${backendBaseUrl}/api/history/${walletAddress}`);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.message || "Unable to load usage history.");
  }

  return data.history || [];
}
