// API marketplace card for signing and dispatching a paid request.
import { useEffect, useState } from "react";

import {
  formatUsdLike,
  getDefaultRequestBody,
  ipfsUrl,
} from "../lib/blockchain";

export default function APICard({ api, loading, onCall, response }) {
  const [bodyText, setBodyText] = useState(getDefaultRequestBody(api));
  const [error, setError] = useState("");

  useEffect(() => {
    setBodyText(getDefaultRequestBody(api));
    setError("");
  }, [api.id, api.endpoint]);

  async function handleCall() {
    try {
      const parsed = bodyText.trim() ? JSON.parse(bodyText) : {};
      setError("");
      await onCall(api, parsed);
    } catch (runtimeError) {
      setError(
        runtimeError.name === "SyntaxError"
          ? "Request body must be valid JSON."
          : runtimeError.message
      );
    }
  }

  return (
    <article className="api-card panel">
      <div className="api-card-header">
        <div>
          <p className="eyebrow">API #{api.id}</p>
          <h3>{api.name}</h3>
        </div>
        <span className={`status-pill ${api.active ? "live" : "offline"}`}>
          {api.active ? "Live" : "Offline"}
        </span>
      </div>

      <p className="hint">
        Endpoint slug: <span className="mono">{api.endpoint}</span>
      </p>
      <p className="price-tag">{formatUsdLike(api.pricePerCall)} mUSDC per call</p>

      {api.documentationCID ? (
        <a
          className="ghost-link"
          href={ipfsUrl(api.documentationCID)}
          rel="noreferrer"
          target="_blank"
        >
          View IPFS docs
        </a>
      ) : null}

      <label className="field-label" htmlFor={`payload-${api.id}`}>
        Request body
      </label>
      <textarea
        id={`payload-${api.id}`}
        className="code-input"
        rows={7}
        value={bodyText}
        onChange={(event) => setBodyText(event.target.value)}
      />

      {error ? <p className="warning-text">{error}</p> : null}

      <button className="action-button" disabled={loading || !api.active} onClick={handleCall}>
        {loading ? "Calling..." : "Call API"}
      </button>

      {response ? (
        <div className="response-box">
          <p className="eyebrow">Latest response</p>
          <pre>{JSON.stringify(response.result, null, 2)}</pre>
          {response.settlement ? (
            <p className="hint">
              Settled onchain in <span className="mono">{response.settlement.txHash}</span>
            </p>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}
