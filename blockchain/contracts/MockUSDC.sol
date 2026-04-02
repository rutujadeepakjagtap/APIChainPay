// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @title MockUSDC
/// @notice A permissive local-demo ERC20 used to simulate USDC-style micropayments.
contract MockUSDC is ERC20 {
    uint8 private constant TOKEN_DECIMALS = 6;

    constructor() ERC20("Mock USD Coin", "mUSDC") {}

    /// @notice Keeps the token aligned with USDC's 6 decimal places.
    function decimals() public pure override returns (uint8) {
        return TOKEN_DECIMALS;
    }

    /// @notice Public minting is intentionally left open for local testing only.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
