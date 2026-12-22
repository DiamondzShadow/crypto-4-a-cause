// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CharityClaims} from "./CharityClaims.sol";
import {ISanctionsList} from "./DonationRouter.sol";

/// @title PrivateGifts
/// @notice Private giving for Crypto 4 A Cause. A donor pays from a shielded AnomaPay balance: AnomaPay's shared
///         forwarder calls `give`, so the gift lands in CharityClaims under the charity's wallet like any other, with
///         97.5% to the charity when it claims, but no donor wallet is ever linked to it.
/// @dev    This contract is the gift's donor of record, so no donor can take a private gift back. That's deliberate:
///         AnomaPay's forwarder is shared by all its users, so a gift recorded under it could otherwise be reclaimed by
///         any of them after a year. Nor is money stranded while the fallback charity can receive: a gift its charity
///         hasn't claimed within CharityClaims' `RECLAIM_AFTER` plus `GRACE` (a wrong address, a lost key, a charity
///         sanctioned later), and USDC sent here by mistake, can only go on to `fallbackCharity`, fixed at deployment,
///         as a new gift (`recoverExpired`, `sweep`; anyone may call them, nobody can redirect them). Deploy with a
///         durable multisig charity wallet as the fallback.
///         `receipt` is the donor's private proof of the gift: keccak256(secret, charity, amount, label), see
///         `receiptFor`. The donor shows the preimage to the charity, which checks it against the gift's `ref` in the
///         CharityClaims `Donated` event and issues an acknowledgment. Nothing about it is public until the donor says.
contract PrivateGifts is ReentrancyGuard {
    using SafeERC20 for IERC20;

    CharityClaims public immutable claims;
    IERC20 public immutable usdc;
    /// @notice Where unclaimed private gifts and stray USDC go, as a new gift. A charity wallet, fixed for good.
    address public immutable fallbackCharity;
    /// @notice Extra time after CharityClaims' `RECLAIM_AFTER` before anyone can move an unclaimed private gift on, so
    ///         a charity claiming late isn't beaten to it.
    uint256 public constant GRACE = 30 days;

    event PrivateGift(uint256 indexed giftId, address indexed charity, uint256 amount, bytes32 receipt);
    event Recovered(uint256 indexed giftId, uint256 amount);

    error Sanctioned(address account);
    error NothingToSweep();
    error BadFallback();
    error InGrace(uint256 giftId, uint256 availableAt);

    constructor(CharityClaims claims_, address fallbackCharity_) {
        if (
            fallbackCharity_ == address(0) || fallbackCharity_ == address(claims_) || fallbackCharity_ == address(this)
                || fallbackCharity_ == claims_.treasury()
        ) revert BadFallback();
        claims = claims_;
        usdc = claims_.token();
        fallbackCharity = fallbackCharity_;
    }

    /// @notice Gives `amount` USDC (already approved by the caller) to `charity` through CharityClaims.
    ///         The caller (AnomaPay's forwarder, or anyone calling directly) is screened against the same sanctions list
    ///         CharityClaims uses, since CharityClaims itself only ever sees this contract.
    function give(address charity, uint256 amount, bytes32 receipt) external nonReentrant returns (uint256 giftId) {
        ISanctionsList list = claims.sanctions();
        if (address(list) != address(0) && list.isSanctioned(msg.sender)) revert Sanctioned(msg.sender);
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        usdc.forceApprove(address(claims), amount);
        giftId = claims.donate(charity, amount, receipt);
        emit PrivateGift(giftId, charity, amount, receipt);
    }

    /// @notice Moves private gifts their charity never claimed (past CharityClaims' `RECLAIM_AFTER`) on to
    ///         `fallbackCharity` as one new gift. Anyone may call it; the money can go nowhere else.
    function recoverExpired(uint256[] calldata ids) external nonReentrant returns (uint256 giftId) {
        uint256 wait = claims.RECLAIM_AFTER() + GRACE;
        for (uint256 i; i < ids.length; ++i) {
            (, uint64 createdAt,,,,) = claims.gifts(ids[i]);
            if (block.timestamp < createdAt + wait) revert InGrace(ids[i], createdAt + wait);
        }
        uint256 before = usdc.balanceOf(address(this));
        claims.reclaim(ids);
        uint256 amount = usdc.balanceOf(address(this)) - before;
        giftId = _toFallback(amount);
    }

    /// @notice Passes any USDC sitting here (sent by mistake) on to `fallbackCharity` as a new gift.
    function sweep() external nonReentrant returns (uint256 giftId) {
        uint256 amount = usdc.balanceOf(address(this));
        if (amount == 0) revert NothingToSweep();
        giftId = _toFallback(amount);
    }

    function _toFallback(uint256 amount) private returns (uint256 giftId) {
        usdc.forceApprove(address(claims), amount);
        giftId = claims.donate(fallbackCharity, amount, bytes32(0));
        emit Recovered(giftId, amount);
    }

    /// @notice The receipt commitment a donor puts in `give`, from a random 32-byte secret only they hold. Compute it
    ///         locally in the browser: calling this over a remote RPC would show the secret to the RPC operator.
    function receiptFor(bytes32 secret, address charity, uint256 amount, string calldata label) external pure returns (bytes32) {
        return keccak256(abi.encode(secret, charity, amount, label));
    }
}
