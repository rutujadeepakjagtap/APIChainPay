// Deployment script that seeds demo APIs and writes addresses/ABIs for the apps.
const fs = require("fs");
const path = require("path");

const hre = require("hardhat");

const PLACEHOLDER_CIDS = {
  weather: "bafybeigdyrzt2demoqweatherdoccid0000000000000000001",
  sentiment: "bafybeigdyrzt2demosentimentdoccid000000000000000002",
};

async function main() {
  const { ethers, artifacts, network } = hre;
  const [deployer, weatherProvider, sentimentProvider] = await ethers.getSigners();

  console.log(`Deploying APIChainPay with ${deployer.address} on ${network.name}...`);

  const MockUSDC = await ethers.getContractFactory("MockUSDC");
  const mockUSDC = await MockUSDC.deploy();
  await mockUSDC.waitForDeployment();

  const APIRegistry = await ethers.getContractFactory("APIRegistry");
  const apiRegistry = await APIRegistry.deploy();
  await apiRegistry.waitForDeployment();

  const Escrow = await ethers.getContractFactory("Escrow");
  const escrow = await Escrow.deploy(await mockUSDC.getAddress());
  await escrow.waitForDeployment();

  const operatorAddress = process.env.OPERATOR_ADDRESS || deployer.address;
  const Metering = await ethers.getContractFactory("Metering");
  const metering = await Metering.deploy(
    await apiRegistry.getAddress(),
    await escrow.getAddress(),
    deployer.address
  );
  await metering.waitForDeployment();

  await (await escrow.setMeteringContract(await metering.getAddress())).wait();

  if (operatorAddress.toLowerCase() !== deployer.address.toLowerCase()) {
    const operatorRole = await metering.OPERATOR_ROLE();
    await (await metering.grantRole(operatorRole, operatorAddress)).wait();
  }

  const weatherFee = ethers.parseUnits("0.05", 6);
  const sentimentFee = ethers.parseUnits("0.02", 6);

  await (
    await apiRegistry
      .connect(weatherProvider)
      .registerAPI("Weather Oracle", "weather", PLACEHOLDER_CIDS.weather, weatherFee)
  ).wait();

  await (
    await apiRegistry
      .connect(sentimentProvider)
      .registerAPI("Market Sentiment", "sentiment", PLACEHOLDER_CIDS.sentiment, sentimentFee)
  ).wait();

  const providerNetwork = await ethers.provider.getNetwork();
  const deploymentBlock = await ethers.provider.getBlockNumber();

  const output = {
    project: "APIChainPay",
    chainId: Number(providerNetwork.chainId),
    rpcUrl: process.env.RPC_URL || "http://127.0.0.1:8545",
    deploymentBlock,
    addresses: {
      mockUSDC: await mockUSDC.getAddress(),
      apiRegistry: await apiRegistry.getAddress(),
      escrow: await escrow.getAddress(),
      metering: await metering.getAddress(),
    },
    abis: {
      MockUSDC: (await artifacts.readArtifact("MockUSDC")).abi,
      APIRegistry: (await artifacts.readArtifact("APIRegistry")).abi,
      Escrow: (await artifacts.readArtifact("Escrow")).abi,
      Metering: (await artifacts.readArtifact("Metering")).abi,
    },
  };

  const outputs = [
    path.join(__dirname, "../../frontend/lib/contracts.json"),
    path.join(__dirname, "../../backend/contracts.json"),
  ];

  for (const outputPath of outputs) {
    fs.writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`);
    console.log(`Wrote deployment metadata to ${outputPath}`);
  }

  console.log("Deployment complete.");
  console.table(output.addresses);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
