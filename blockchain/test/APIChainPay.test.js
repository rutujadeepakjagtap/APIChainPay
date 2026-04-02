// Contract tests covering registration, escrow, and metered payment settlement.
const { expect } = require("chai");
const { anyValue } = require("@nomicfoundation/hardhat-chai-matchers/withArgs");
const { ethers } = require("hardhat");

describe("APIChainPay", function () {
  let token;
  let registry;
  let escrow;
  let metering;
  let deployer;
  let apiProvider;
  let user;
  let operator;

  beforeEach(async function () {
    [deployer, apiProvider, user, operator] = await ethers.getSigners();

    const MockUSDC = await ethers.getContractFactory("MockUSDC");
    token = await MockUSDC.deploy();
    await token.waitForDeployment();

    const APIRegistry = await ethers.getContractFactory("APIRegistry");
    registry = await APIRegistry.deploy();
    await registry.waitForDeployment();

    const Escrow = await ethers.getContractFactory("Escrow");
    escrow = await Escrow.deploy(await token.getAddress());
    await escrow.waitForDeployment();

    const Metering = await ethers.getContractFactory("Metering");
    metering = await Metering.deploy(await registry.getAddress(), await escrow.getAddress(), deployer.address);
    await metering.waitForDeployment();

    await (await escrow.setMeteringContract(await metering.getAddress())).wait();
    await (await metering.grantRole(await metering.OPERATOR_ROLE(), operator.address)).wait();

    await (
      await registry
        .connect(apiProvider)
        .registerAPI("Weather Oracle", "weather", "bafy-weather-docs", ethers.parseUnits("0.25", 6))
    ).wait();

    await (await token.mint(user.address, ethers.parseUnits("10", 6))).wait();
    await (await token.connect(user).approve(await escrow.getAddress(), ethers.parseUnits("10", 6))).wait();
    await (await escrow.connect(user).deposit(ethers.parseUnits("10", 6))).wait();
  });

  it("stores API registry metadata for providers", async function () {
    const listing = await registry.getAPI(0);

    expect(listing.id).to.equal(0n);
    expect(listing.provider).to.equal(apiProvider.address);
    expect(listing.endpoint).to.equal("weather");
    expect(listing.documentationCID).to.equal("bafy-weather-docs");
  });

  it("settles the provider payment and emits usage logs", async function () {
    const fee = ethers.parseUnits("0.25", 6);
    const requestId = ethers.keccak256(ethers.toUtf8Bytes("request-1"));

    await expect(metering.connect(operator).recordCall(user.address, 0, requestId))
      .to.emit(metering, "CallLogged")
      .withArgs(user.address, 0, fee, apiProvider.address, requestId, anyValue);

    expect(await escrow.availableBalance(user.address)).to.equal(ethers.parseUnits("9.75", 6));
    expect(await token.balanceOf(apiProvider.address)).to.equal(fee);
    expect(await metering.usageCount(user.address, 0)).to.equal(1n);
  });

  it("blocks duplicate settlement for the same request id", async function () {
    const requestId = ethers.keccak256(ethers.toUtf8Bytes("request-duplicate"));

    await (await metering.connect(operator).recordCall(user.address, 0, requestId)).wait();

    await expect(metering.connect(operator).recordCall(user.address, 0, requestId)).to.be.revertedWith(
      "Request already settled"
    );
  });
});
