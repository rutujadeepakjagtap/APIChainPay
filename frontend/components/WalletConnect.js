// Wallet connection strip used across the landing page and dashboard.
import Link from "next/link";
import { useAccount, useChainId, useConnect, useDisconnect } from "wagmi";

import { localChain, shortenAddress } from "../lib/blockchain";

export default function WalletConnect() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  const connector = connectors[0];

  return (
    <div className="wallet-bar panel">
      <div>
        <p className="eyebrow">Wallet</p>
        <strong>{isConnected ? shortenAddress(address) : "MetaMask not connected"}</strong>
        {isConnected && chainId !== localChain.id ? (
          <p className="warning-text">
            Switch MetaMask to Hardhat Localhost ({localChain.id}) before sending transactions.
          </p>
        ) : null}
      </div>

      <div className="wallet-actions">
        <Link href="/" className="ghost-link">
          Home
        </Link>
        <Link href="/dashboard" className="ghost-link">
          Dashboard
        </Link>
        {!isConnected ? (
          <button
            className="action-button"
            disabled={!connector || isPending}
            onClick={() => connect({ connector })}
          >
            {isPending ? "Connecting..." : "Connect Wallet"}
          </button>
        ) : (
          <button className="action-button secondary" onClick={() => disconnect()}>
            Disconnect
          </button>
        )}
      </div>
    </div>
  );
}
