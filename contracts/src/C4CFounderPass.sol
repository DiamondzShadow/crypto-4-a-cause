// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/// @title C4CFounderPass
/// @notice One pass for each edition of the 2023 Crypto 4 a Cause NFT collections, carrying its
///         collection as the pass's tier. Every pass is minted in the constructor: outside holders of the
///         2023 NFTs receive theirs directly, the rest go to the treasury Safe to award to early donors
///         and charities. The supply is fixed at deploy; there is no mint function.
/// @dev    Holding a pass is what the platform checks for founder benefits. Metadata is built on-chain;
///         only the image location can change, through the admin Safe.
contract C4CFounderPass is ERC721, AccessControl {
    using Strings for uint256;

    string[4] private TIER_NAMES = ["Lions Mane", "Crypto Val", "AfricAid", "Causes Collective"];
    string[4] private TIER_SLUGS = ["lions-mane", "crypto-val", "africaid", "causes-collective"];

    /// @notice Tier of each pass (index into the tier names).
    mapping(uint256 => uint8) public tierOf;
    uint256 public immutable totalSupply;
    /// @notice Base URL of the tier images: image = imageBase + tier slug + ".png".
    string public imageBase;

    event ImageBaseUpdated(string imageBase);

    error LengthMismatch();
    error UnknownTier(uint8 tier);
    error ZeroAddress();

    /// @param admin      The Safe that can change the image location.
    /// @param recipients Owner of each pass, in token-id order starting at 1.
    /// @param tiers      Tier of each pass (0 Lions Mane, 1 Crypto Val, 2 AfricAid, 3 Causes Collective).
    constructor(address admin, string memory imageBase_, address[] memory recipients, uint8[] memory tiers)
        ERC721("C4C Founder Pass", "C4CFP")
    {
        if (admin == address(0)) revert ZeroAddress();
        if (recipients.length != tiers.length || recipients.length == 0) revert LengthMismatch();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        imageBase = imageBase_;
        for (uint256 i; i < recipients.length; ++i) {
            if (tiers[i] > 3) revert UnknownTier(tiers[i]);
            tierOf[i + 1] = tiers[i];
            _mint(recipients[i], i + 1);
        }
        totalSupply = recipients.length;
    }

    function tierName(uint256 tokenId) external view returns (string memory) {
        _requireOwned(tokenId);
        return TIER_NAMES[tierOf[tokenId]];
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        uint8 t = tierOf[tokenId];
        bytes memory json = abi.encodePacked(
            '{"name":"C4C Founder Pass #',
            tokenId.toString(),
            '","description":"A founding member of Crypto 4 a Cause. Issued for the ',
            TIER_NAMES[t],
            ' edition of the 2023 collections. Holders get founder standing on crypto4ac.com.","image":"',
            imageBase,
            TIER_SLUGS[t],
            '.png","external_url":"https://crypto4ac.com/founders","attributes":[{"trait_type":"Tier","value":"',
            TIER_NAMES[t],
            '"}]}'
        );
        return string.concat("data:application/json;base64,", Base64.encode(json));
    }

    function setImageBase(string calldata imageBase_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        imageBase = imageBase_;
        emit ImageBaseUpdated(imageBase_);
    }

    function supportsInterface(bytes4 id) public view override(ERC721, AccessControl) returns (bool) {
        return super.supportsInterface(id);
    }
}
