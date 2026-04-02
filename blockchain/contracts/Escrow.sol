// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Escrow
/// @notice Holds user balances and releases ERC20 funds to providers after successful calls.
contract Escrow is Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    IERC20 public immutable paymentToken;
    address public meteringContract;

    mapping(address => uint256) private balances;
    mapping(bytes32 => bool) public processedRequestIds;

    event Deposited(address indexed user, uint256 amount);
    event Withdrawn(address indexed user, uint256 amount);
    event MeteringContractUpdated(address indexed meteringContract);
    event PaymentReleased(address indexed user, address indexed provider, uint256 fee, bytes32 indexed requestId);

    constructor(address tokenAddress) Ownable(msg.sender) {
        require(tokenAddress != address(0), "Invalid token");
        paymentToken = IERC20(tokenAddress);
    }

    modifier onlyMetering() {
        require(msg.sender == meteringContract, "Only metering contract");
        _;
    }

    /// @notice Sets the contract that is allowed to finalize paid usage records.
    function setMeteringContract(address newMeteringContract) external onlyOwner {
        require(newMeteringContract != address(0), "Invalid metering");
        meteringContract = newMeteringContract;
        emit MeteringContractUpdated(newMeteringContract);
    }

    /// @notice Pulls approved ERC20 funds into escrow for later metered spending.
    function deposit(uint256 amount) external nonReentrant {
        require(amount > 0, "Amount must be greater than zero");

        balances[msg.sender] += amount;
        paymentToken.safeTransferFrom(msg.sender, address(this), amount);

        emit Deposited(msg.sender, amount);
    }

    /// @notice Lets users reclaim any unused prepaid balance.
    function withdraw(uint256 amount) external nonReentrant {
        require(amount > 0, "Amount must be greater than zero");
        require(balances[msg.sender] >= amount, "Insufficient escrow balance");

        balances[msg.sender] -= amount;
        paymentToken.safeTransfer(msg.sender, amount);

        emit Withdrawn(msg.sender, amount);
    }

    /// @notice Exposes the prepaid balance that the backend checks before routing a request.
    function availableBalance(address user) external view returns (uint256) {
        return balances[user];
    }

    /// @notice Moves a metered fee from escrow to the API provider once a request succeeds.
    function settlePayment(
        address user,
        address provider,
        uint256 fee,
        bytes32 requestId
    ) external onlyMetering nonReentrant {
        require(user != address(0), "Invalid user");
        require(provider != address(0), "Invalid provider");
        require(fee > 0, "Invalid fee");
        require(!processedRequestIds[requestId], "Request already settled");
        require(balances[user] >= fee, "Insufficient escrow balance");

        processedRequestIds[requestId] = true;
        balances[user] -= fee;
        paymentToken.safeTransfer(provider, fee);

        emit PaymentReleased(user, provider, fee, requestId);
    }
}
