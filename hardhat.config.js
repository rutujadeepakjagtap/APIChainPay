// Root Hardhat config so `npx hardhat node` works from the repository root.
const path = require("path");

const { subtask } = require("hardhat/config");
const {
  TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD,
  TASK_COMPILE_SOLIDITY_LOG_DOWNLOAD_COMPILER_END,
  TASK_COMPILE_SOLIDITY_LOG_DOWNLOAD_COMPILER_START,
} = require("hardhat/builtin-tasks/task-names");
require("@nomicfoundation/hardhat-toolbox");
const {
  CompilerDownloader,
  CompilerPlatform,
} = require("hardhat/internal/solidity/compiler/downloader");
const { getCompilersDir } = require("hardhat/internal/util/global-dir");

// Force the WASM compiler build to avoid native solc spawn issues on some Windows setups.
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD).setAction(
  async ({ quiet, solcVersion }, { run }) => {
    const compilersCache = await getCompilersDir();
    const wasmDownloader = CompilerDownloader.getConcurrencySafeDownloader(
      CompilerPlatform.WASM,
      compilersCache
    );

    await wasmDownloader.downloadCompiler(
      solcVersion,
      async (isCompilerDownloaded) => {
        await run(TASK_COMPILE_SOLIDITY_LOG_DOWNLOAD_COMPILER_START, {
          solcVersion,
          isCompilerDownloaded,
          quiet,
        });
      },
      async (isCompilerDownloaded) => {
        await run(TASK_COMPILE_SOLIDITY_LOG_DOWNLOAD_COMPILER_END, {
          solcVersion,
          isCompilerDownloaded,
          quiet,
        });
      }
    );

    const compiler = await wasmDownloader.getCompiler(solcVersion);

    if (!compiler) {
      throw new Error(`Unable to load the WASM compiler for Solidity ${solcVersion}.`);
    }

    return compiler;
  }
);

const networks = {
  hardhat: {
    chainId: 31337,
  },
  localhost: {
    url: process.env.RPC_URL || "http://127.0.0.1:8545",
    chainId: 31337,
  },
};

if (process.env.BASE_SEPOLIA_RPC_URL && process.env.DEPLOYER_PRIVATE_KEY) {
  networks.baseSepolia = {
    url: process.env.BASE_SEPOLIA_RPC_URL,
    accounts: [process.env.DEPLOYER_PRIVATE_KEY],
  };
}

if (process.env.OPTIMISM_SEPOLIA_RPC_URL && process.env.DEPLOYER_PRIVATE_KEY) {
  networks.optimismSepolia = {
    url: process.env.OPTIMISM_SEPOLIA_RPC_URL,
    accounts: [process.env.DEPLOYER_PRIVATE_KEY],
  };
}

module.exports = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  defaultNetwork: "hardhat",
  networks,
  paths: {
    sources: path.resolve(__dirname, "blockchain/contracts"),
    tests: path.resolve(__dirname, "blockchain/test"),
    cache: path.resolve(__dirname, "blockchain/cache"),
    artifacts: path.resolve(__dirname, "blockchain/artifacts"),
  },
};
