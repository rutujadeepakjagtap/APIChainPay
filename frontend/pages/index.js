// Landing page introducing the decentralized micropayment flow.
import Link from "next/link";
import { useEffect, useState } from "react";

import WalletConnect from "../components/WalletConnect";
import {
  backendBaseUrl,
  fetchBackendHealth,
  formatUsdLike,
  getStartupMessage,
  ipfsUrl,
} from "../lib/blockchain";

export default function Home() {
  const [apis, setApis] = useState([]);
  const [message, setMessage] = useState(
    "Start the backend and deploy the contracts to load the marketplace."
  );

  useEffect(() => {
    async function loadListings() {
      try {
        const health = await fetchBackendHealth();
        const startupMessage = getStartupMessage(health);

        if (startupMessage) {
          setApis([]);
          setMessage(startupMessage);
          return;
        }

        const response = await fetch(`${backendBaseUrl}/api/listings`);
        const data = await response.json();

        if (!response.ok) {
          throw new Error(data.message || "Unable to load API listings.");
        }

        setApis(data.apis || []);
        setMessage("");
      } catch (error) {
        setMessage(error.message);
      }
    }

    loadListings();
  }, []);

  return (
    <main className="page-shell">
      <WalletConnect />

      <section className="hero panel">
        <div className="hero-grid">
          <div>
            <p className="eyebrow">APIChainPay</p>
            <h1>Meter every API call and settle the fee onchain.</h1>
            <p className="hero-copy">
              This demo combines Solidity contracts, an Express gateway, and a Wagmi-powered
              dashboard so API consumers can prepay into escrow and providers get paid
              automatically when a request succeeds.
            </p>

            <div className="cta-row">
              <Link href="/dashboard" className="action-button">
                Open Dashboard
              </Link>
              <a
                className="action-button secondary"
                href="https://github.com/graphprotocol/graph-node"
                rel="noreferrer"
                target="_blank"
              >
                Event Indexing Pattern
              </a>
            </div>
          </div>

          <div className="stat-grid">
            <div className="stat-card">
              <span>Prepaid escrow</span>
              <strong>ERC20 balance rails</strong>
            </div>
            <div className="stat-card">
              <span>Settlement engine</span>
              <strong>Metering + Escrow</strong>
            </div>
            <div className="stat-card">
              <span>Docs storage</span>
              <strong>IPFS CID onchain</strong>
            </div>
            <div className="stat-card">
              <span>Gateway auth</span>
              <strong>Wallet signatures</strong>
            </div>
          </div>
        </div>
      </section>

      <section className="panel section-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">How it works</p>
            <h2>Pay-per-call with a single onchain settlement step</h2>
          </div>
        </div>

        <div className="steps-grid">
          <div className="step-card">
            <strong>1. Connect and fund</strong>
            <p>Mint demo mUSDC, approve Escrow, and preload the balance you want to spend.</p>
          </div>
          <div className="step-card">
            <strong>2. Sign the request</strong>
            <p>The frontend signs the payload so the gateway can prove wallet intent off-chain.</p>
          </div>
          <div className="step-card">
            <strong>3. Proxy the provider</strong>
            <p>The backend checks escrow, forwards the request, and only settles on success.</p>
          </div>
          <div className="step-card">
            <strong>4. Index the event</strong>
            <p>The `CallLogged` event becomes the basis for a lightweight TheGraph-style history.</p>
          </div>
        </div>
      </section>

      <section className="panel section-card">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Marketplace</p>
            <h2>Registered APIs</h2>
          </div>
          {message ? <p className="warning-text">{message}</p> : null}
        </div>

        <div className="market-grid">
          {apis.map((api) => (
            <article key={api.id} className="market-preview">
              <p className="eyebrow">API #{api.id}</p>
              <h3>{api.name}</h3>
              <p className="price-tag">{formatUsdLike(api.pricePerCall)} mUSDC per request</p>
              <p className="hint">
                Route: <span className="mono">{api.endpoint}</span>
              </p>
              {api.documentationCID ? (
                <a
                  className="ghost-link"
                  href={ipfsUrl(api.documentationCID)}
                  rel="noreferrer"
                  target="_blank"
                >
                  Open docs CID
                </a>
              ) : null}
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
