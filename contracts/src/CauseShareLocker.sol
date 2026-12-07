// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title CauseShareLocker (Story L1, chain 1514)
/// @notice Story-side leg of the cause-IP backer-tranche bridge. The slice of a cause's
///         Royalty Tokens earmarked for backers is LOCKED here so an equal amount of
///         {CauseRoyaltyShare} can be minted 1:1 on Polygon; a backer later redeems by burning
///         the share on Polygon, and the keeper releases the underlying RT back here.
/// @dev    Phase B of docs/CAUSE-IP-DESIGN.md (§3.2). BRMG-patterned (mirrors `RoyaltyShareLocker`).
///         Story 1514 is not on CCIP, so custody is coordinated by a trusted keeper holding
///         MESSENGER_ROLE — the same intra-protocol trust model BRMG uses (the protocol owns
///         both ends):
///           1. The carved-RT holder calls {lockShares} under a deterministic `ref`.
///           2. Keeper observes {SharesLocked} and mints the mirror on Polygon
///              (CauseRoyaltyShare.mintMirror(ref, to, amount)).
///           3. A backer burns the mirror on Polygon (burnAndRelease); the keeper observes it
///              and calls {releaseShares} here.
///         Releases are POOLED per `rtToken`: `lockedOf` bounds total outflow so the keeper can
///         never release more RT than was bridged in (no mirror is ever unbacked).
contract CauseShareLocker is AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @dev Keeper that mirrors custody to Polygon and releases RT on redemption.
    bytes32 public constant MESSENGER_ROLE = keccak256("MESSENGER_ROLE");

    struct Lock {
        address rtToken; // Royalty Token (ERC-20) bridged
        uint256 amount; // RT amount locked under this ref
        address beneficiary; // informational: who the mirror is minted for
        bool exists;
    }

    /// @notice ref => the lock that minted mirror on Polygon. ref is caller-chosen and
    ///         deterministic (keeper: keccak(causeRef, rtToken)); used for mint-side
    ///         idempotency, NOT for release accounting.
    mapping(bytes32 ref => Lock) public locks;

    /// @notice rtToken => RT currently held here and still owed to mirror holders.
    mapping(address rtToken => uint256) public lockedOf;

    event SharesLocked(
        bytes32 indexed ref, address indexed rtToken, uint256 amount, address indexed beneficiary
    );
    event SharesReleased(address indexed rtToken, address indexed to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error RefExists();
    error ExceedsLocked(uint256 requested, uint256 locked);

    constructor(address admin) {
        if (admin == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice Lock a slice of RT under `ref` so the keeper can mint the Polygon mirror 1:1.
    /// @dev    Caller MUST have approved this contract for `amount` of `rtToken`.
    function lockShares(bytes32 ref, address rtToken, uint256 amount, address beneficiary)
        external
        nonReentrant
    {
        if (rtToken == address(0) || beneficiary == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (locks[ref].exists) revert RefExists();

        // Record the RT ACTUALLY received, not the requested amount, so a fee-on-transfer /
        // deflationary RT can't make lockedOf exceed real custody and break the 1:1 backing
        // (which would later block releaseShares or let the keeper over-mint the mirror).
        uint256 balBefore = IERC20(rtToken).balanceOf(address(this));
        IERC20(rtToken).safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = IERC20(rtToken).balanceOf(address(this)) - balBefore;
        if (received == 0) revert ZeroAmount();

        locks[ref] = Lock({rtToken: rtToken, amount: received, beneficiary: beneficiary, exists: true});
        lockedOf[rtToken] += received;
        emit SharesLocked(ref, rtToken, received, beneficiary);
    }

    /// @notice Release locked RT back to a Story recipient when a backer redeems on Polygon.
    ///         Keeper only; bounded by `lockedOf[rtToken]` so no unbacked RT can leave.
    function releaseShares(address rtToken, address to, uint256 amount)
        external
        onlyRole(MESSENGER_ROLE)
        nonReentrant
    {
        if (rtToken == address(0) || to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        uint256 locked = lockedOf[rtToken];
        if (amount > locked) revert ExceedsLocked(amount, locked);
        lockedOf[rtToken] = locked - amount;
        IERC20(rtToken).safeTransfer(to, amount);
        emit SharesReleased(rtToken, to, amount);
    }
}
