// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";

/// @title CauseIPNFT (Story L1, chain 1514)
/// @notice ONE token per approved charity — the NFT that is registered as a Story **IP Asset**
///         (with a PIL license + Royalty Module) representing the cause's brand, mission,
///         campaign content, and impact datasets. Minted post-KYB by the keeper.
/// @dev    Phase B of docs/CAUSE-IP-DESIGN.md (§3.1). BRMG-patterned (mirrors `ArtistNFT`):
///         the on-chain token holds IDENTITY + POINTERS to the Story objects; the actual IP
///         Asset registration, PIL attachment, and Royalty-Module wiring are performed
///         off-chain via the Story SDK by the keeper (Story 1514 is not on CCIP), which then
///         records the resulting addresses here with {linkStoryIp}. Soulbound by default
///         (a cause's identity shouldn't drift); admin may unlock a token if custody must move
///         (e.g. to a governance Safe).
contract CauseIPNFT is ERC721, AccessControl {
    using Strings for uint256;

    bytes32 public constant KEEPER_ROLE = keccak256("KEEPER_ROLE");

    /// @notice Pointers to the Story objects created for this cause (set post-registration).
    struct StoryIP {
        address ipId; // Story IP Asset account for this NFT
        uint256 licenseTermsId; // attached PIL terms id
        address royaltyVault; // Story royalty vault that accrues licensing income
        address rtToken; // Royalty Token (ERC-20) minted for the IP
        address backerShare; // Polygon CauseRoyaltyShare for the carved backer tranche
        bool linked; // true once the keeper has wired the above
    }

    uint256 private _lastId;
    mapping(uint256 tokenId => bytes32) public causeRefOf; // off-chain cause/charity key
    mapping(bytes32 causeRef => uint256) public tokenOfCause; // causeRef => tokenId (0 = none)
    mapping(uint256 tokenId => string) private _metadataURI; // mission/brand/impact JSON (IPFS)
    mapping(uint256 tokenId => StoryIP) public storyIP;
    mapping(uint256 tokenId => bool) public transferable; // soulbound unless unlocked

    event CauseRegistered(uint256 indexed tokenId, bytes32 indexed causeRef, address indexed owner);
    event MetadataUpdated(uint256 indexed tokenId, string uri);
    event StoryIpLinked(
        uint256 indexed tokenId, address ipId, uint256 licenseTermsId, address royaltyVault, address rtToken
    );
    event BackerShareLinked(uint256 indexed tokenId, address backerShare);
    event TransferableSet(uint256 indexed tokenId, bool transferable);

    error ZeroAddress();
    error CauseExists(bytes32 causeRef);
    error UnknownToken(uint256 tokenId);
    error Soulbound(uint256 tokenId);

    constructor(address admin) ERC721("C4C Cause IP", "CAUSE") {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ---------------------------------------------------------------------
    // Registration (keeper, post-KYB)
    // ---------------------------------------------------------------------

    /// @notice Mint the cause's IP NFT to `owner` (the charity wallet or a protocol Safe).
    ///         The keeper then registers it as a Story IP Asset off-chain and calls
    ///         {linkStoryIp}. Soulbound on mint.
    function registerCause(address owner, bytes32 causeRef, string calldata metadataURI)
        external
        onlyRole(KEEPER_ROLE)
        returns (uint256 tokenId)
    {
        if (owner == address(0)) revert ZeroAddress();
        if (tokenOfCause[causeRef] != 0) revert CauseExists(causeRef);
        tokenId = ++_lastId;
        causeRefOf[tokenId] = causeRef;
        tokenOfCause[causeRef] = tokenId;
        _metadataURI[tokenId] = metadataURI;
        _safeMint(owner, tokenId);
        emit CauseRegistered(tokenId, causeRef, owner);
        emit MetadataUpdated(tokenId, metadataURI);
    }

    /// @notice Record the Story objects created for this cause's IP. Keeper only.
    function linkStoryIp(
        uint256 tokenId,
        address ipId,
        uint256 licenseTermsId,
        address royaltyVault,
        address rtToken
    ) external onlyRole(KEEPER_ROLE) {
        _requireOwned(tokenId);
        if (ipId == address(0) || royaltyVault == address(0) || rtToken == address(0)) revert ZeroAddress();
        StoryIP storage s = storyIP[tokenId];
        s.ipId = ipId;
        s.licenseTermsId = licenseTermsId;
        s.royaltyVault = royaltyVault;
        s.rtToken = rtToken;
        s.linked = true;
        emit StoryIpLinked(tokenId, ipId, licenseTermsId, royaltyVault, rtToken);
    }

    /// @notice Link the Polygon backer-tranche share (CauseRoyaltyShare). Keeper only.
    function linkBackerShare(uint256 tokenId, address backerShare) external onlyRole(KEEPER_ROLE) {
        _requireOwned(tokenId);
        if (backerShare == address(0)) revert ZeroAddress();
        storyIP[tokenId].backerShare = backerShare;
        emit BackerShareLinked(tokenId, backerShare);
    }

    /// @notice Update the off-chain metadata (mission / impact reports). Keeper only.
    function setMetadataURI(uint256 tokenId, string calldata uri) external onlyRole(KEEPER_ROLE) {
        _requireOwned(tokenId);
        _metadataURI[tokenId] = uri;
        emit MetadataUpdated(tokenId, uri);
    }

    /// @notice Unlock/lock transfers for a token (custody moves). Admin only.
    function setTransferable(uint256 tokenId, bool allowed) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _requireOwned(tokenId);
        transferable[tokenId] = allowed;
        emit TransferableSet(tokenId, allowed);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    function totalMinted() external view returns (uint256) {
        return _lastId;
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        StoryIP memory s = storyIP[tokenId];
        string memory json = string.concat(
            '{"name":"C4C Cause IP #',
            tokenId.toString(),
            '","description":"A charity registered as a Story IP Asset under the C4C Cause-Endowment.",',
            '"external_url":"',
            _metadataURI[tokenId],
            '","attributes":[',
            '{"trait_type":"cause_ref","value":"',
            uint256(causeRefOf[tokenId]).toHexString(32),
            '"},{"trait_type":"story_ip_linked","value":"',
            s.linked ? "true" : "false",
            '"},{"trait_type":"royalty_vault","value":"',
            Strings.toHexString(s.royaltyVault),
            '"},{"trait_type":"backer_share","value":"',
            Strings.toHexString(s.backerShare),
            '"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(bytes(json)));
    }

    function supportsInterface(bytes4 interfaceId)
        public
        view
        override(ERC721, AccessControl)
        returns (bool)
    {
        return super.supportsInterface(interfaceId);
    }

    // ---------------------------------------------------------------------
    // Soulbound (identity, not a freely-traded asset) — mint/burn always allowed
    // ---------------------------------------------------------------------

    function _update(address to, uint256 tokenId, address auth) internal override returns (address) {
        address from = _ownerOf(tokenId);
        if (from != address(0) && to != address(0) && !transferable[tokenId]) {
            revert Soulbound(tokenId);
        }
        return super._update(to, tokenId, auth);
    }
}
