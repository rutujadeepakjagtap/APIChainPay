"use strict";

const fs = require("fs");
const path = require("path");
const { spawn, spawnSync, execFileSync } = require("child_process");
const readline = require("readline");

const projectRoot = path.resolve(__dirname, "..");
const runtimeDir = path.join(projectRoot, ".runtime");
const isWindows = process.platform === "win32";
const requiredPackages = [
  { name: "next", specifier: "next/package.json" },
  { name: "hardhat", specifier: "hardhat/package.json" },
  { name: "concurrently", specifier: "concurrently/package.json" },
  { name: "eslint", specifier: "eslint/package.json" },
];

const services = {
  chain: {
    label: "chain",
    port: 8545,
    command: process.execPath,
    args: [
      path.join(projectRoot, "node_modules", "hardhat", "internal", "cli", "bootstrap.js"),
      "node",
    ],
    ready: waitForRpcReady,
  },
  backend: {
    label: "backend",
    port: 4000,
    command: process.execPath,
    args: [path.join(projectRoot, "backend", "server.js")],
    ready: () => waitForHttpOk("http://127.0.0.1:4000/api/ready"),
  },
  frontend: {
    label: "frontend",
    port: 3000,
    command: process.execPath,
    args: [
      path.join(projectRoot, "node_modules", "next", "dist", "bin", "next"),
      "dev",
      "frontend",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3000",
    ],
    ready: () => waitForHttpOk("http://127.0.0.1:3000"),
  },
};

const childProcesses = new Map();
let shuttingDown = false;

main().catch(async (error) => {
  console.error(`[dev-local] ${error.message}`);
  await shutdown(1);
});

async function main() {
  ensureRuntimeDir();
  runPreflightChecks();
  cleanRuntimeFiles();

  for (const port of [3000, 4000, 8545]) {
    freePort(port);
  }

  await startService("chain");
  await runDeployment();
  await startService("backend");
  await startService("frontend");
  await smokeCheck();

  console.log("[dev-local] APIChainPay is ready.");
  console.log("[dev-local] Frontend: http://127.0.0.1:3000");
  console.log("[dev-local] Backend:  http://127.0.0.1:4000");
  console.log("[dev-local] Chain:    http://127.0.0.1:8545");

  process.on("SIGINT", () => shutdown(0));
  process.on("SIGTERM", () => shutdown(0));
}

function ensureRuntimeDir() {
  fs.mkdirSync(runtimeDir, { recursive: true });
}

function runPreflightChecks() {
  maybeRelaunchWithPinnedNode();
  checkNodeVersion();
  checkRequiredPackages();
}

function maybeRelaunchWithPinnedNode() {
  const major = Number(process.versions.node.split(".")[0]);
  const pinnedVersion = getPinnedNodeVersion();

  if (major === 20 || !pinnedVersion) {
    return;
  }

  const pinnedNodePath = findPinnedNodeBinary(pinnedVersion);

  if (!pinnedNodePath || path.resolve(pinnedNodePath) === path.resolve(process.execPath)) {
    return;
  }

  console.log(
    `[dev-local] Detected ${process.version}. Relaunching with pinned Node ${pinnedVersion} from ${pinnedNodePath}.`
  );

  const result = spawnSync(pinnedNodePath, process.argv.slice(1), {
    cwd: projectRoot,
    env: process.env,
    stdio: "inherit",
  });

  if (result.error) {
    throw result.error;
  }

  process.exit(result.status ?? 1);
}

function checkNodeVersion() {
  const major = Number(process.versions.node.split(".")[0]);
  const pinnedVersion = getPinnedNodeVersion();

  if (major === 20) {
    return;
  }

  throw new Error(
    [
      `Unsupported Node runtime: detected ${process.version}.`,
      pinnedVersion
        ? `This repo requires Node 20.x for local startup and is pinned to ${pinnedVersion} in .nvmrc.`
        : "This repo requires Node 20.x for local startup.",
      "Run `nvm use` (or install Node 20.x), then run `npm install`, and retry `npm run dev:local`.",
    ].join(" ")
  );
}

function getPinnedNodeVersion() {
  const nvmrcPath = path.join(projectRoot, ".nvmrc");

  if (!fs.existsSync(nvmrcPath)) {
    return "";
  }

  return fs.readFileSync(nvmrcPath, "utf8").trim();
}

function findPinnedNodeBinary(pinnedVersion) {
  const candidates = [];

  if (process.env.NVM_HOME) {
    candidates.push(path.join(process.env.NVM_HOME, pinnedVersion, nodeBinaryName()));
  }

  if (process.env.NVM_SYMLINK) {
    candidates.push(path.join(process.env.NVM_SYMLINK, nodeBinaryName()));
  }

  return candidates.find((candidate) => fs.existsSync(candidate)) || "";
}

function nodeBinaryName() {
  return isWindows ? "node.exe" : "node";
}

function checkRequiredPackages() {
  const missingPackages = requiredPackages
    .filter(({ specifier }) => !canResolvePackage(specifier))
    .map(({ name }) => name);

  if (missingPackages.length === 0) {
    return;
  }

  throw new Error(
    [
      `Missing local dependencies: ${missingPackages.join(", ")}.`,
      "Run `npm install` with Node 20.x to restore the local toolchain before using `npm run dev:local`.",
    ].join(" ")
  );
}

function canResolvePackage(specifier) {
  try {
    require.resolve(specifier, { paths: [projectRoot] });
    return true;
  } catch (error) {
    return false;
  }
}

function cleanRuntimeFiles() {
  const entries = fs.existsSync(runtimeDir) ? fs.readdirSync(runtimeDir) : [];

  for (const entry of entries) {
    if (entry.endsWith(".pid") || entry.endsWith(".log")) {
      try {
        fs.rmSync(path.join(runtimeDir, entry), { force: true });
      } catch (error) {
        if (!["ENOENT", "EPERM", "EBUSY", "EACCES"].includes(error.code)) {
          throw error;
        }
      }
    }
  }
}

function freePort(port) {
  const pids = getListeningPids(port);

  for (const pid of pids) {
    if (pid === process.pid) {
      continue;
    }

    try {
      if (isWindows) {
        execFileSync("taskkill", ["/PID", String(pid), "/T", "/F"], { stdio: "ignore" });
      } else {
        process.kill(pid, "SIGTERM");
      }
      console.log(`[dev-local] Freed port ${port} by stopping PID ${pid}.`);
    } catch (error) {
      console.warn(`[dev-local] Unable to stop PID ${pid} on port ${port}: ${error.message}`);
    }
  }
}

function getListeningPids(port) {
  const output = execFileSync("netstat", ["-ano", "-p", "tcp"], {
    cwd: projectRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  const lines = output.split(/\r?\n/);
  const pids = new Set();

  for (const line of lines) {
    if (!line.includes("LISTENING")) {
      continue;
    }

    const columns = line.trim().split(/\s+/);
    if (columns.length < 5) {
      continue;
    }

    const localAddress = columns[1];
    const pid = Number(columns[4]);
    const addressPort = Number(localAddress.split(":").pop());

    if (addressPort === port && Number.isFinite(pid)) {
      pids.add(pid);
    }
  }

  return [...pids];
}

async function startService(name) {
  const service = services[name];
  const outPath = path.join(runtimeDir, `${service.label}.out.log`);
  const errPath = path.join(runtimeDir, `${service.label}.err.log`);
  const outStream = createLogStream(outPath);
  const errStream = createLogStream(errPath);

  console.log(`[dev-local] Starting ${service.label}...`);

  const child = spawn(service.command, service.args, {
    cwd: projectRoot,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  childProcesses.set(service.label, child);
  fs.writeFileSync(path.join(runtimeDir, `${service.label}.pid`), `${child.pid}\n`);

  pipeOutput(child.stdout, service.label, outStream);
  pipeOutput(child.stderr, `${service.label}:err`, errStream);

  try {
    await waitForServiceReady(child, service);
  } catch (error) {
    throw new Error(formatStartupFailure(service.label, error));
  }

  child.once("exit", (code, signal) => {
    if (shuttingDown) {
      return;
    }

    console.error(
      `[dev-local] ${service.label} exited unexpectedly (code=${code ?? "null"}, signal=${signal ?? "null"}).`
    );
    shutdown(code || 1);
  });
}

function pipeOutput(stream, label, fileStream) {
  const rl = readline.createInterface({ input: stream });

  rl.on("line", (line) => {
    fileStream.write(`${line}\n`);
    console.log(`[${label}] ${line}`);
  });

  rl.on("close", () => {
    fileStream.end();
  });
}

async function runDeployment() {
  console.log("[dev-local] Deploying contracts to localhost...");

  try {
    await runCommand(
      "deploy",
      process.execPath,
      [
        path.join(projectRoot, "node_modules", "hardhat", "internal", "cli", "bootstrap.js"),
        "run",
        "blockchain/scripts/deploy.js",
        "--network",
        "localhost",
      ],
      {
        DEPLOY_LOG: path.join(runtimeDir, "deploy.out.log"),
        DEPLOY_ERR_LOG: path.join(runtimeDir, "deploy.err.log"),
      }
    );
  } catch (error) {
    throw new Error(formatStartupFailure("deploy", error));
  }
}

async function runCommand(label, command, args, logPaths = {}) {
  const outStream = createLogStream(logPaths.DEPLOY_LOG || path.join(runtimeDir, `${label}.out.log`));
  const errStream = createLogStream(logPaths.DEPLOY_ERR_LOG || path.join(runtimeDir, `${label}.err.log`));

  await new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: projectRoot,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    pipeOutput(child.stdout, label, outStream);
    pipeOutput(child.stderr, `${label}:err`, errStream);

    child.once("exit", (code) => {
      if (code === 0) {
        resolve();
        return;
      }

      reject(new Error(`${label} failed with exit code ${code}.`));
    });
  });
}

async function waitForRpcReady() {
  await waitFor(async () => {
    const response = await fetch("http://127.0.0.1:8545", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        method: "eth_chainId",
        params: [],
        id: 1,
      }),
    });
    return response.ok;
  }, "Hardhat RPC");
}

async function waitForHttpOk(url) {
  await waitFor(async () => {
    const response = await fetch(url);
    return response.ok;
  }, url);
}

async function waitForServiceReady(child, service) {
  await new Promise((resolve, reject) => {
    let settled = false;

    const finish = (callback, value) => {
      if (settled) {
        return;
      }

      settled = true;
      child.off("error", onError);
      child.off("exit", onExit);
      callback(value);
    };

    const onError = (error) => {
      finish(reject, error);
    };

    const onExit = (code, signal) => {
      finish(
        reject,
        new Error(
          `${service.label} exited before becoming ready (code=${code ?? "null"}, signal=${signal ?? "null"}).`
        )
      );
    };

    child.once("error", onError);
    child.once("exit", onExit);

    Promise.resolve()
      .then(() => service.ready())
      .then(() => finish(resolve))
      .catch((error) => finish(reject, error));
  });
}

function formatStartupFailure(label, error) {
  const outLog = path.relative(projectRoot, path.join(runtimeDir, `${label}.out.log`));
  const errLog = path.relative(projectRoot, path.join(runtimeDir, `${label}.err.log`));

  return [
    `${capitalize(label)} startup failed: ${error.message}`,
    `See \`${outLog}\` and \`${errLog}\` for details.`,
  ].join(" ");
}

function createLogStream(logPath) {
  const resolvedPath = resolveWritableLogPath(logPath);
  return fs.createWriteStream(resolvedPath, { flags: "a" });
}

function resolveWritableLogPath(logPath) {
  try {
    const handle = fs.openSync(logPath, "a");
    fs.closeSync(handle);
    return logPath;
  } catch (error) {
    if (!["EPERM", "EBUSY", "EACCES"].includes(error.code)) {
      throw error;
    }

    const parsed = path.parse(logPath);
    const fallbackPath = path.join(
      parsed.dir,
      `${parsed.name}.${Date.now()}${parsed.ext || ".log"}`
    );
    const fallbackHandle = fs.openSync(fallbackPath, "a");
    fs.closeSync(fallbackHandle);
    console.warn(
      `[dev-local] Using fallback log file ${path.basename(fallbackPath)} because ${path.basename(logPath)} is locked.`
    );
    return fallbackPath;
  }
}

async function waitFor(check, label, timeoutMs = 30000) {
  const startedAt = Date.now();
  let lastError = null;

  while (Date.now() - startedAt < timeoutMs) {
    try {
      if (await check()) {
        return;
      }
    } catch (error) {
      lastError = error;
    }

    await sleep(500);
  }

  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`);
}

async function smokeCheck() {
  const health = await fetchJson("http://127.0.0.1:4000/api/ready");
  if (!health.ready || !health.rpc?.ok || !health.contracts?.ready) {
    throw new Error("Backend health check did not report a ready chain and deployed contracts.");
  }

  const listings = await fetchJson("http://127.0.0.1:4000/api/listings");
  if (!listings.success || !Array.isArray(listings.apis) || listings.apis.length < 2) {
    throw new Error("Marketplace listings are not available after deployment.");
  }

  const [homeResponse, dashboardResponse] = await Promise.all([
    fetch("http://127.0.0.1:3000"),
    fetch("http://127.0.0.1:3000/dashboard"),
  ]);

  if (!homeResponse.ok || !dashboardResponse.ok) {
    throw new Error("Frontend smoke check failed to load / or /dashboard.");
  }
}

async function fetchJson(url) {
  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`Request to ${url} failed with status ${response.status}.`);
  }

  return response.json();
}

async function shutdown(exitCode) {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;

  for (const child of childProcesses.values()) {
    try {
      if (isWindows) {
        execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
        });
      } else {
        child.kill("SIGTERM");
      }
    } catch (error) {
      // Ignore already-exited children during shutdown.
    }
  }

  await sleep(250);
  process.exit(exitCode);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function capitalize(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
