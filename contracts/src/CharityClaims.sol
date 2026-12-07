// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {ISanctionsList} from "./DonationRouter.sol";

/// @notice The part of C4CLock this contract reads: a holder's locked C4C and when the lock ends.
interface IC4CLockView {
    function lockOf(address holder) external view returns (uint128 amount, uint48 end, uint256 passId);
}

/// @title CharityClaims
/// @notice A stablecoin gift waits here, under the charity's wallet, until the charity claims it. Claiming is how the
///         charity accepts the platform fee: the claim pays the fee to the treasury and the rest to the charity.
///         A charity with at least `discountMinLocked` C4C in a running C4CLock lock pays `discountFeeBps` instead.
///         If a gift is never claimed, its donor can take it back after `RECLAIM_AFTER`.
/// @dev    Nobody else can move a gift: the admin (the Foundation's Safe) has no function that touches one. It can
///         only pause new gifts, set the fee for future gifts (capped at 5%), the discount, the treasury and the
///         sanctions list, and return tokens sent here outside `donate` (`rescueExcess` never goes below what waiting
///         gifts hold). Each gift's fee is fixed when it is made; the discount can only lower it. A charity claims
///         itself (`claim`) or signs a claim that anyone may submit and pay the gas for (`claimWithSig`); either way
///         the money goes only where the charity's wallet says. Claims and reclaims work while paused.
contract CharityClaims is AccessControl, ReentrancyGuard, Pausable, EIP712 {
    using SafeERC20 for IERC20;

    uint256 public constant BPS = 10_000;
    /// @notice Hard ceiling on the fee: 5%.
    uint256 public constant MAX_FEE_BPS = 500;
    /// @notice How long a gift waits for its charity before the donor may take it back.
    uint256 public constant RECLAIM_AFTER = 365 days;
    /// @notice Most gifts one claim or reclaim may settle (keeps a call well inside a block).
    uint256 public constant MAX_BATCH = 200;
    bytes32 public constant CLAIM_TYPEHASH =
        keccak256("Claim(address charity,bytes32 idsHash,address to,uint256 nonce,uint256 deadline)");

    enum State {
        None,
        Waiting,
        Claimed,
        Reclaimed
    }

    struct Gift {
        address donor; // 20 bytes
        uint64 createdAt; // 8
        uint16 feeBps; // 2
        State state; // 1
        address charity; // 20 bytes, next slot
        uint96 amount; // 12
    }

    IERC20 public immutable token;
    /// @notice C4CLock, read for the discount. Zero = no discount.
    IC4CLockView public immutable lock;
    /// @notice Fee in basis points for new gifts (250 = 2.5%).
    uint256 public feeBps;
    /// @notice Fee for a charity with enough C4C locked (200 = 2%). Never raises a gift's own fee.
    uint256 public discountFeeBps;
    /// @notice C4C (18 decimals) a charity must have in a running lock for the discount.
    uint256 public discountMinLocked;
    /// @notice Where fees go: the platform treasury Safe.
    address public treasury;
    /// @notice Sanctions list checked on gifts, claims and reclaims; zero = off.
    ISanctionsList public sanctions;

    /// @notice Gifts by id, starting at 1.
    mapping(uint256 => Gift) public gifts;
    uint256 public giftCount;
    /// @notice Sum of all waiting gifts: what this contract must always hold.
    uint256 public outstanding;
    /// @notice Signed-claim nonces, per charity wallet.
    mapping(address => uint256) public nonces;

    event Donated(
        uint256 indexed id, address indexed donor, address indexed charity, bytes32 ref, uint256 amount, uint256 feeBps
    );
    event Claimed(uint256 indexed id, address indexed charity, address to, uint256 toCharity, uint256 fee);
    event Reclaimed(uint256 indexed id, address indexed donor, uint256 amount);
    event FeeUpdated(uint256 oldBps, uint256 newBps);
    event DiscountUpdated(uint256 feeBps, uint256 minLocked);
    event TreasuryUpdated(address oldTreasury, address newTreasury);
    event SanctionsListUpdated(address list);
    event ExcessRescued(address to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error AmountTooLarge();
    error FeeTooHigh(uint256 bps);
    error SelfDonation();
    error Sanctioned(address account);
    error NotWaiting(uint256 id);
    error NotYourGift(uint256 id);
    error TooEarly(uint256 id, uint256 availableAt);
    error BadBatch();
    error Expired();
    error BadSignature();

    constructor(
        IERC20 token_,
        IC4CLockView lock_,
        address admin,
        address treasury_,
        uint256 feeBps_,
        uint256 discountFeeBps_,
        uint256 discountMinLocked_,
        ISanctionsList sanctions_
    ) EIP712("C4C CharityClaims", "1") {
        if (address(token_) == address(0) || admin == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (feeBps_ > MAX_FEE_BPS) revert FeeTooHigh(feeBps_);
        if (discountFeeBps_ > MAX_FEE_BPS) revert FeeTooHigh(discountFeeBps_);
        token = token_;
        lock = lock_;
        treasury = treasury_;
        feeBps = feeBps_;
        discountFeeBps = discountFeeBps_;
        discountMinLocked = discountMinLocked_;
        sanctions = sanctions_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ---- donors

    /// @notice Give `amount` to `charity`. The donor must have approved this contract for `amount`.
    /// @return id The gift's id; the charity claims by id.
    function donate(address charity, uint256 amount, bytes32 ref) public nonReentrant whenNotPaused returns (uint256 id) {
        if (charity == address(0)) revert ZeroAddress();
        if (charity == address(this) || charity == treasury || charity == msg.sender) revert SelfDonation();
        if (amount == 0) revert ZeroAmount();
        if (amount > type(uint96).max) revert AmountTooLarge();
        _notSanctioned(msg.sender);
        _notSanctioned(charity);
        id = ++giftCount;
        gifts[id] = Gift({
            donor: msg.sender,
            createdAt: uint64(block.timestamp),
            feeBps: uint16(feeBps),
            state: State.Waiting,
            charity: charity,
            amount: uint96(amount)
        });
        outstanding += amount;
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit Donated(id, msg.sender, charity, ref, amount, feeBps);
    }

    /// @notice Same as `donate`, approving with an EIP-2612 signature so it takes one transaction.
    /// @dev    A failed permit is ignored when the allowance is already enough, so a front-run permit can't block it.
    function donateWithPermit(address charity, uint256 amount, bytes32 ref, uint256 deadline, uint8 v, bytes32 r, bytes32 s)
        external
        returns (uint256)
    {
        try IERC20Permit(address(token)).permit(msg.sender, address(this), amount, deadline, v, r, s) {} catch {}
        return donate(charity, amount, ref);
    }

    /// @notice Take back gifts their charity hasn't claimed within `RECLAIM_AFTER`. Only the gift's donor can.
    function reclaim(uint256[] calldata ids) external nonReentrant {
        if (ids.length == 0 || ids.length > MAX_BATCH) revert BadBatch();
        _notSanctioned(msg.sender);
        uint256 total;
        for (uint256 i; i < ids.length; ++i) {
            Gift storage g = gifts[ids[i]];
            if (g.state != State.Waiting) revert NotWaiting(ids[i]);
            if (g.donor != msg.sender) revert NotYourGift(ids[i]);
            uint256 at = uint256(g.createdAt) + RECLAIM_AFTER;
            if (block.timestamp < at) revert TooEarly(ids[i], at);
            g.state = State.Reclaimed;
            total += g.amount;
            emit Reclaimed(ids[i], msg.sender, g.amount);
        }
        outstanding -= total;
        token.safeTransfer(msg.sender, total);
    }

    // ---- charities

    /// @notice Does `charity` have enough C4C in a running lock for the discount?
    function hasDiscount(address charity) public view returns (bool) {
        if (address(lock) == address(0) || discountMinLocked == 0) return false;
        (uint128 amount, uint48 end,) = lock.lockOf(charity);
        return amount >= discountMinLocked && end > block.timestamp;
    }

    /// @notice The fee `charity` pays on a gift made with `giftFeeBps`, right now.
    function feeBpsFor(address charity, uint256 giftFeeBps) public view returns (uint256) {
        return hasDiscount(charity) && discountFeeBps < giftFeeBps ? discountFeeBps : giftFeeBps;
    }

    /// @notice What claiming `ids` for `charity` pays the charity and the treasury now. Skips gifts that aren't
    ///         waiting or aren't the charity's.
    function quoteClaim(address charity, uint256[] calldata ids) external view returns (uint256 toCharity, uint256 fee) {
        bool discount = hasDiscount(charity);
        for (uint256 i; i < ids.length; ++i) {
            Gift storage g = gifts[ids[i]];
            if (g.state != State.Waiting || g.charity != charity) continue;
            uint256 bps = discount && discountFeeBps < g.feeBps ? discountFeeBps : g.feeBps;
            uint256 f = (uint256(g.amount) * bps) / BPS;
            fee += f;
            toCharity += g.amount - f;
        }
    }

    /// @notice Claim gifts made to the calling wallet, accepting the platform fee. The fee goes to the treasury and
    ///         the rest to `to` (the charity's own wallet or another it chooses).
    function claim(uint256[] calldata ids, address to) external nonReentrant returns (uint256 toCharity, uint256 fee) {
        return _claim(msg.sender, ids, to);
    }

    /// @notice Claim with the charity wallet's EIP-712 signature (an EOA, including one with an EIP-7702 delegation,
    ///         or a contract wallet via EIP-1271), so
    ///         anyone can submit it and pay the gas. The signature fixes the gifts, the destination and a deadline.
    function claimWithSig(address charity, uint256[] calldata ids, address to, uint256 deadline, bytes calldata signature)
        external
        nonReentrant
        returns (uint256 toCharity, uint256 fee)
    {
        _useSignature(charity, ids, to, deadline, signature);
        return _claim(charity, ids, to);
    }

    function _useSignature(address charity, uint256[] calldata ids, address to, uint256 deadline, bytes calldata signature)
        private
    {
        if (block.timestamp > deadline) revert Expired();
        bytes32 digest = claimDigest(charity, ids, to, nonces[charity], deadline);
        // The wallet's own key first: an EOA with an EIP-7702 delegation has code, and OpenZeppelin's checker would
        // then ask only EIP-1271. Contract wallets (Safes, smart accounts) answer through EIP-1271.
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(digest, signature);
        if (!(err == ECDSA.RecoverError.NoError && signer == charity)
            && !SignatureChecker.isValidERC1271SignatureNow(charity, digest, signature)) revert BadSignature();
        ++nonces[charity];
    }

    /// @notice The EIP-712 digest a charity signs for `claimWithSig`.
    function claimDigest(address charity, uint256[] calldata ids, address to, uint256 nonce, uint256 deadline)
        public
        view
        returns (bytes32)
    {
        return _hashTypedDataV4(
            keccak256(abi.encode(CLAIM_TYPEHASH, charity, keccak256(abi.encodePacked(ids)), to, nonce, deadline))
        );
    }

    function _claim(address charity, uint256[] calldata ids, address to) private returns (uint256 toCharity, uint256 fee) {
        if (ids.length == 0 || ids.length > MAX_BATCH) revert BadBatch();
        if (to == address(0)) revert ZeroAddress();
        _notSanctioned(charity);
        _notSanctioned(to);
        bool discount = hasDiscount(charity);
        for (uint256 i; i < ids.length; ++i) {
            (uint256 net, uint256 f) = _settle(ids[i], charity, to, discount);
            toCharity += net;
            fee += f;
        }
        outstanding -= toCharity + fee;
        if (toCharity > 0) token.safeTransfer(to, toCharity);
        if (fee > 0) token.safeTransfer(treasury, fee);
    }

    /// @dev Marks one waiting gift of `charity` claimed and returns its split.
    function _settle(uint256 id, address charity, address to, bool discount) private returns (uint256 net, uint256 f) {
        Gift storage g = gifts[id];
        if (g.state != State.Waiting) revert NotWaiting(id);
        if (g.charity != charity) revert NotYourGift(id);
        g.state = State.Claimed;
        uint256 bps = discount && discountFeeBps < g.feeBps ? discountFeeBps : g.feeBps;
        f = (uint256(g.amount) * bps) / BPS;
        net = g.amount - f;
        emit Claimed(id, charity, to, net, f);
    }

    // ---- admin (never touches a waiting gift)

    function setFeeBps(uint256 newBps) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newBps > MAX_FEE_BPS) revert FeeTooHigh(newBps);
        emit FeeUpdated(feeBps, newBps);
        feeBps = newBps;
    }

    function setDiscount(uint256 newFeeBps, uint256 newMinLocked) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newFeeBps > MAX_FEE_BPS) revert FeeTooHigh(newFeeBps);
        discountFeeBps = newFeeBps;
        discountMinLocked = newMinLocked;
        emit DiscountUpdated(newFeeBps, newMinLocked);
    }

    function setTreasury(address newTreasury) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newTreasury == address(0)) revert ZeroAddress();
        emit TreasuryUpdated(treasury, newTreasury);
        treasury = newTreasury;
    }

    function setSanctionsList(ISanctionsList list) external onlyRole(DEFAULT_ADMIN_ROLE) {
        sanctions = list;
        emit SanctionsListUpdated(address(list));
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }

    /// @notice Return tokens sent here outside `donate`. Never reaches into waiting gifts.
    function rescueExcess(address to) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (to == address(0)) revert ZeroAddress();
        uint256 bal = token.balanceOf(address(this));
        uint256 excess = bal > outstanding ? bal - outstanding : 0;
        if (excess == 0) revert ZeroAmount();
        token.safeTransfer(to, excess);
        emit ExcessRescued(to, excess);
    }

    function _notSanctioned(address a) private view {
        if (address(sanctions) != address(0) && sanctions.isSanctioned(a)) revert Sanctioned(a);
    }
}
