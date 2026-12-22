// Wallet connection strip used across the landing page and dashboard.
import Link from "next/link";
import { useState } from "react";
import {
  useAccount,
  useChainId,
  useConnect,
  useDisconnect,
  useSwitchChain,
} from "wagmi";

import { localChain, shortenAddress } from "../lib/blockchain";

export default function WalletConnect() {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const [connectMessage, setConnectMessage] = useState("");
  const { connectAsync, connectors, error, isPending, reset } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChainAsync, isPending: isSwitchingChain } = useSwitchChain();

  const connector =
    connectors.find((item) => item.id === "metaMask" || item.name === "MetaMask") ||
    connectors[0];

  async function handleConnect() {
    if (!connector) {
      setConnectMessage(
        "MetaMask was not detected in this browser. Open the MetaMask extension and refresh the page."
      );
      return;
    }

    try {
      reset();
      setConnectMessage("Approve the wallet connection in MetaMask.");
      await connectAsync({
        connector,
        chainId: localChain.id,
      });
      setConnectMessage("");
    } catch (runtimeError) {
      setConnectMessage(formatConnectError(runtimeError));
    }
  }

  async function handleSwitchNetwork() {
    try {
      setConnectMessage(`Approve the network switch to Hardhat Localhost (${localChain.id}).`);
      await switchChainAsync({
        chainId: localChain.id,
      });
      setConnectMessage("");
    } catch (runtimeError) {
      setConnectMessage(formatConnectError(runtimeError));
    }
  }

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
        {connectMessage || error ? (
          <p className="warning-text">{connectMessage || formatConnectError(error)}</p>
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
            onClick={handleConnect}
          >
            {isPending ? "Connecting..." : "Connect MetaMask"}
          </button>
        ) : (
          <>
            {chainId !== localChain.id ? (
              <button
                className="action-button"
                disabled={isSwitchingChain}
                onClick={handleSwitchNetwork}
              >
                {isSwitchingChain ? "Switching..." : "Switch Network"}
              </button>
            ) : null}
            <button className="action-button secondary" onClick={() => disconnect()}>
              Disconnect
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function formatConnectError(error) {
  const message = error?.shortMessage || error?.message || "";

  if (!message) {
    return "Unable to connect to MetaMask.";
  }

  const normalized = message.toLowerCase();

  if (normalized.includes("provider not found")) {
    return "MetaMask was not detected. Open the extension, unlock it, and refresh the page.";
  }

  if (normalized.includes("user rejected")) {
    return "The MetaMask request was rejected. Open MetaMask and approve the connection request.";
  }

  if (normalized.includes("already pending") || normalized.includes("resource unavailable")) {
    return "A MetaMask request is already open. Open the extension and finish or cancel it first.";
  }

  if (normalized.includes("chain") && normalized.includes("not configured")) {
    return `Hardhat Localhost (${localChain.id}) is not configured in MetaMask yet. Approve the network add request in MetaMask.`;
  }

  return message;
}
