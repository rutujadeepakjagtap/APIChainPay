// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title APIRegistry
/// @notice Registers provider-owned APIs and stores the metadata used by the gateway.
contract APIRegistry {
    struct APIListing {
        uint256 id;
        string name;
        address provider;
        string endpoint;
        string documentationCID;
        uint256 pricePerCall;
        bool active;
    }

    uint256 public apiCount;
    mapping(uint256 => APIListing) private listings;

    event APIRegistered(
        uint256 indexed apiId,
        address indexed provider,
        string name,
        string endpoint,
        string documentationCID,
        uint256 pricePerCall
    );
    event APIUpdated(
        uint256 indexed apiId,
        string endpoint,
        string documentationCID,
        uint256 pricePerCall,
        bool active
    );

    modifier onlyExistingAPI(uint256 apiId) {
        require(apiId < apiCount, "API does not exist");
        _;
    }

    modifier onlyProvider(uint256 apiId) {
        require(listings[apiId].provider == msg.sender, "Caller is not provider");
        _;
    }

    /// @notice Creates a new listing owned by the caller.
    function registerAPI(
        string calldata name,
        string calldata endpoint,
        string calldata documentationCID,
        uint256 pricePerCall
    ) external returns (uint256 apiId) {
        require(bytes(name).length > 0, "Name is required");
        require(bytes(endpoint).length > 0, "Endpoint is required");
        require(pricePerCall > 0, "Price must be greater than zero");

        apiId = apiCount;
        apiCount += 1;

        listings[apiId] = APIListing({
            id: apiId,
            name: name,
            provider: msg.sender,
            endpoint: endpoint,
            documentationCID: documentationCID,
            pricePerCall: pricePerCall,
            active: true
        });

        emit APIRegistered(apiId, msg.sender, name, endpoint, documentationCID, pricePerCall);
    }

    /// @notice Lets providers keep pricing, docs, and routing data up to date.
    function updateAPI(
        uint256 apiId,
        string calldata endpoint,
        string calldata documentationCID,
        uint256 pricePerCall,
        bool active
    ) external onlyExistingAPI(apiId) onlyProvider(apiId) {
        require(bytes(endpoint).length > 0, "Endpoint is required");
        require(pricePerCall > 0, "Price must be greater than zero");

        APIListing storage listing = listings[apiId];
        listing.endpoint = endpoint;
        listing.documentationCID = documentationCID;
        listing.pricePerCall = pricePerCall;
        listing.active = active;

        emit APIUpdated(apiId, endpoint, documentationCID, pricePerCall, active);
    }

    /// @notice Returns the full metadata needed by the frontend and backend.
    function getAPI(uint256 apiId) external view onlyExistingAPI(apiId) returns (APIListing memory) {
        return listings[apiId];
    }

    /// @notice Returns the subset of data required to settle an API call.
    function getSettlementDetails(
        uint256 apiId
    ) external view onlyExistingAPI(apiId) returns (address provider, uint256 pricePerCall, bool active) {
        APIListing storage listing = listings[apiId];
        return (listing.provider, listing.pricePerCall, listing.active);
    }
}
