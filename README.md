# APIChainPay

APIChainPay is a complete full-stack blockchain demo for decentralized API micropayments. Users prepay ERC20 tokens into escrow, sign API requests with their wallet, and the backend only settles payment to the provider after the upstream API call succeeds.

## Stack

- Solidity 0.8.24 + Hardhat
- OpenZeppelin contracts
- Ethereum L2-ready deployment config for Base / Optimism style networks
- Mock USDC ERC20 token for local testing
- Node.js + Express.js gateway
- Ethers.js blockchain integration
- Next.js frontend
- Wagmi + Viem wallet interaction
- IPFS CID storage for API documentation
- Event-based usage indexing inspired by TheGraph patterns

## Project Structure

```text
apichainpay/
|-- blockchain/
|   |-- contracts/
|   |   |-- APIRegistry.sol
|   |   |-- Escrow.sol
|   |   |-- Metering.sol
|   |   `-- MockUSDC.sol
|   |-- scripts/
|   |   `-- deploy.js
|   |-- test/
|   |   `-- APIChainPay.test.js
|   `-- hardhat.config.js
|-- backend/
|   |-- contracts.json
|   |-- gateway.js
|   |-- routes/
|   |   `-- apiProxy.js
|   `-- server.js
|-- frontend/
|   |-- components/
|   |   |-- APICard.js
|   |   `-- WalletConnect.js
|   |-- lib/
|   |   |-- blockchain.js
|   |   `-- contracts.json
|   |-- pages/
|   |   |-- _app.js
|   |   |-- dashboard.js
|   |   `-- index.js
|   `-- styles/
|       `-- globals.css
|-- hardhat.config.js
|-- package.json
`-- README.md
```

## Smart Contracts

### `APIRegistry.sol`

- Registers APIs onchain
- Stores provider address, endpoint slug, IPFS docs CID, and price per call
- Lets providers update listing metadata and pricing

### `Escrow.sol`

- Accepts ERC20 token deposits from users
- Tracks prepaid balances
- Releases funds to providers when metering confirms a successful call
- Prevents duplicate settlement with request IDs

### `Metering.sol`

- Emits `CallLogged(user, apiId, fee, provider, requestId, timestamp)`
- Keeps a lightweight usage counter
- Atomically calls `Escrow.settlePayment(...)` for successful requests

### `MockUSDC.sol`

- Local demo token with 6 decimals
- Open minting for development convenience only

## Backend Flow

The gateway route is:

```text
POST /api/proxy/:slug
```

For every request, the backend:

1. Receives the signed request payload.
2. Verifies the wallet signature with `ethers.verifyMessage`.
3. Checks the user's escrow balance onchain.
4. Forwards the request to a real provider route.
5. Calls `Metering.recordCall(...)` if the provider succeeds.
6. Returns the provider result plus the settlement transaction hash.

The repo includes two demo provider APIs:

- `weather`
- `sentiment`

## Frontend Flow

1. Connect MetaMask.
2. Mint demo mUSDC.
3. Approve the Escrow contract.
4. Deposit mUSDC into escrow.
5. Sign a paid API request.
6. Let the backend proxy the request and settle the fee.
7. Read the event-backed usage history in the dashboard.

## Installation

```bash
npm install
```

Optional: copy `.env.example` to `.env` if you want to override ports, RPC URLs, or the operator wallet.

## Required Node Version

This repo requires Node `20.18.0` for local startup. `npm run dev:local` now fails fast on unsupported Node versions instead of trying to boot a partial stack.

```bash
nvm use
```

If you do not use `nvm`, install Node `20.18.0` manually before running `npm install` or any local dev command.

## Run Everything With One Command

From the project root:

```bash
npm run dev:local
```

This command:

- Verifies that Node `20.x` is active
- Verifies required local packages are installed
- Clears stale `.runtime` logs and PIDs
- Frees ports `3000`, `4000`, and `8545`
- Starts the local Hardhat chain
- Deploys the contracts to localhost
- Starts the backend on `http://127.0.0.1:4000`
- Starts the frontend on `http://127.0.0.1:3000`

This is now the default way to run the full demo locally.

## Troubleshooting Local Startup

- Wrong Node version:
  Use `node -v` to confirm the active runtime. If it is not `20.18.0`, run `nvm use` and then `npm install`.
- Missing packages:
  If `npm run dev:local` reports missing tools like `next`, `hardhat`, `concurrently`, or `eslint`, reinstall dependencies with `npm install` while Node 20 is active.
- Stale port listeners:
  `npm run dev:local` will reclaim ports `3000`, `4000`, and `8545` after preflight succeeds. If you still have a conflict, stop any manually started `node` or `hardhat` processes and retry.
- Backend returns `503` on `/api/ready`:
  This means the Express server is up but the local RPC at `http://127.0.0.1:8545` is not ready yet. Start the full stack with `npm run dev:local`, or bring up the chain first with `npm run chain` before running `npm run deploy`.
- `/api/health` responds with `200` but reports `ready: false`:
  This is the expected startup status document for the frontend. Inspect the embedded `rpc` and `contracts` fields to see whether the chain or deployment metadata is still missing.
- Chain was restarted after a successful deploy:
  The contract addresses remain in `contracts.json`, but the fresh local chain no longer has bytecode at those addresses. Run `npm run deploy` again, or restart everything with `npm run dev:local`.
- Startup fails mid-boot:
  Check the matching logs in `.runtime`, such as `.runtime/chain.err.log`, `.runtime/deploy.err.log`, `.runtime/backend.err.log`, or `.runtime/frontend.err.log`.

## Run a Local Blockchain

From the project root:

```bash
npx hardhat node
```

This works from the root because the repo includes a root `hardhat.config.js` that points Hardhat at `blockchain/contracts`.

## Deploy Contracts

In a second terminal:

```bash
npm run deploy
```

What this does:

- Deploys `MockUSDC`, `APIRegistry`, `Escrow`, and `Metering`
- Connects Escrow to Metering
- Seeds two example APIs
- Writes deployed addresses and ABI data into:
  - `frontend/lib/contracts.json`
  - `backend/contracts.json`

## Run the Backend and Frontend

With the local chain still running and contracts deployed:

```bash
npm run dev
```

This starts:

- Backend: `http://127.0.0.1:4000`
- Frontend: `http://127.0.0.1:3000`

Use this manual flow only if you intentionally want separate processes. For the normal local workflow, prefer `npm run dev:local`.

## Testing

Compile contracts:

```bash
npx hardhat compile
```

Run tests:

```bash
npm test
```

Create a production frontend build:

```bash
npm run build
```

## MetaMask Localhost Setup

Add a custom network in MetaMask using:

- Network name: `Hardhat Localhost`
- RPC URL: `http://127.0.0.1:8545`
- Chain ID: `31337`
- Currency symbol: `ETH`

Then import one of the default Hardhat test accounts. For local-only demos, the backend defaults to Hardhat account `#0` as the metering operator if `OPERATOR_PRIVATE_KEY` is not set.

## Example Demo Flow

1. Open `http://127.0.0.1:3000/dashboard`.
2. Connect MetaMask on chain `31337`.
3. Click `Mint`.
4. Click `Approve`.
5. Click `Deposit`.
6. Call the `weather` or `sentiment` API.
7. Watch the result appear in the card and the usage event appear in history.

## IPFS Documentation

Each API listing stores a `documentationCID` in `APIRegistry`. The deployment script seeds placeholder CIDs for the demo. In a real deployment:

1. Pin API docs to IPFS.
2. Use the returned CID when registering the API.
3. The frontend can link to the docs through `https://ipfs.io/ipfs/<CID>`.

## L2 Deployment Notes

The Hardhat config can also target:

- `baseSepolia`
- `optimismSepolia`

Set these environment variables before deploying:

- `BASE_SEPOLIA_RPC_URL`
- `OPTIMISM_SEPOLIA_RPC_URL`
- `DEPLOYER_PRIVATE_KEY`

Example:

```bash
npx hardhat run blockchain/scripts/deploy.js --network baseSepolia
```

## Notes

- The backend nonce cache is in-memory for demo simplicity.
- The example provider APIs are local Express routes to keep the project self-contained.
- `CallLogged` events act as the lightweight indexer source for usage history.
