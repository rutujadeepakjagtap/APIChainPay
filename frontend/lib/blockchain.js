// Frontend blockchain helpers shared by the wallet UI and API call flow.
import { createConfig, http } from "wagmi";
import { injected } from "@wagmi/core";
import { defineChain, formatUnits, parseUnits } from "viem";

import contracts from "./contracts.json";

export const zeroAddress = "0x0000000000000000000000000000000000000000";
export const tokenDecimals = 6;
export const backendBaseUrl =
  process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:4000";
export const rpcUrl =
  process.env.NEXT_PUBLIC_RPC_URL || contracts.rpcUrl || "http://127.0.0.1:8545";

export const localChain = defineChain({
  id: Number(contracts.chainId || 31337),
  name: "Hardhat Localhost",
  network: "hardhat-local",
  nativeCurrency: {
    name: "Ether",
    symbol: "ETH",
    decimals: 18,
  },
  rpcUrls: {
    default: { http: [rpcUrl] },
    public: { http: [rpcUrl] },
  },
  blockExplorers: {
    default: {
      name: "Local RPC",
      url: rpcUrl,
    },
  },
  testnet: true,
});

export const contractAddresses = contracts.addresses;
export const abis = contracts.abis;

export const wagmiConfig = createConfig({
  chains: [localChain],
  connectors: [injected()],
  transports: {
    [localChain.id]: http(rpcUrl),
  },
  ssr: true,
});

export function contractsReady() {
  return Object.values(contractAddresses || {}).every(
    (address) => address && address !== zeroAddress
  );
}

export function buildGatewayMessage(payload) {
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

export function toTokenUnits(value) {
  return parseUnits(String(value || "0"), tokenDecimals);
}

export function fromTokenUnits(value) {
  if (value === undefined || value === null) {
    return "0";
  }

  return formatUnits(BigInt(value), tokenDecimals);
}

export function formatUsdLike(value) {
  return Number(fromTokenUnits(value)).toFixed(2);
}

export function shortenAddress(address) {
  if (!address) {
    return "";
  }

  return `${address.slice(0, 6)}...${address.slice(-4)}`;
}

export function ipfsUrl(cid) {
  return cid ? `https://ipfs.io/ipfs/${cid}` : "";
}

export function getDefaultRequestBody(api) {
  if (!api) {
    return JSON.stringify({}, null, 2);
  }

  if (api.endpoint === "weather") {
    return JSON.stringify({ city: "Mumbai" }, null, 2);
  }

  if (api.endpoint === "sentiment") {
    return JSON.stringify({ ticker: "ETH" }, null, 2);
  }

  return JSON.stringify({}, null, 2);
}
