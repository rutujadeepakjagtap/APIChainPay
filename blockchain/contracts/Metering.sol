// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/AccessControl.sol";

interface IAPIRegistry {
    function getSettlementDetails(
        uint256 apiId
    ) external view returns (address provider, uint256 pricePerCall, bool active);
}

interface IEscrow {
    function settlePayment(address user, address provider, uint256 fee, bytes32 requestId) external;
}

/// @title Metering
/// @notice Logs successful calls and atomically triggers provider payments through Escrow.
contract Metering is AccessControl {
    bytes32 public constant OPERATOR_ROLE = keccak256("OPERATOR_ROLE");

    IAPIRegistry public immutable registry;
    IEscrow public immutable escrow;

    mapping(address => mapping(uint256 => uint256)) public usageCount;

    event CallLogged(
        address indexed user,
        uint256 indexed apiId,
        uint256 fee,
        address indexed provider,
        bytes32 requestId,
        uint256 timestamp
    );

    constructor(address registryAddress, address escrowAddress, address admin) {
        require(registryAddress != address(0), "Invalid registry");
        require(escrowAddress != address(0), "Invalid escrow");
        require(admin != address(0), "Invalid admin");

        registry = IAPIRegistry(registryAddress);
        escrow = IEscrow(escrowAddress);

        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(OPERATOR_ROLE, admin);
    }

    /// @notice Records a successful paid API call and settles the corresponding micro-fee.
    function recordCall(address user, uint256 apiId, bytes32 requestId) external onlyRole(OPERATOR_ROLE) {
        require(user != address(0), "Invalid user");

        (address provider, uint256 fee, bool active) = registry.getSettlementDetails(apiId);
        require(active, "API is inactive");

        escrow.settlePayment(user, provider, fee, requestId);
        usageCount[user][apiId] += 1;

        emit CallLogged(user, apiId, fee, provider, requestId, block.timestamp);
    }
}
