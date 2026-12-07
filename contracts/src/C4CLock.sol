// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Checkpoints} from "@openzeppelin/contracts/utils/structs/Checkpoints.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";

/// @title C4CLock
/// @notice Lock C4C for a chosen time to get voting power over where the endowment's interest goes, and
///         the platform benefits that come with a lock. Nothing is paid out: there are no rewards, and the
///         only tokens that ever leave are each holder's own, back to them when their lock ends.
///
///         Voting power = amount x (1 + lock time / 1 year), so a one-year lock counts double. A holder who
///         also deposits a C4C Founder Pass with the lock gets 25% more. Power is set when the lock is made
///         or changed and counts until the lock ends. There is no admin and no way to move anyone's tokens.
/// @dev    Exposes the ERC-5805 reads an OpenZeppelin Governor uses (timestamp clock). No delegation: each
///         holder votes their own lock. The past total counts locks until they are withdrawn, which makes a
///         quorum slightly harder to reach, never easier.
contract C4CLock is ReentrancyGuard, IERC721Receiver {
    using SafeERC20 for IERC20;
    using Checkpoints for Checkpoints.Trace208;

    uint256 public constant MIN_LOCK = 30 days;
    uint256 public constant MAX_LOCK = 365 days;
    uint256 public constant PASS_BOOST_BPS = 12_500;
    uint256 private constant BPS = 10_000;

    IERC20 public immutable c4c;
    IERC721 public immutable founderPass;

    struct Lock {
        uint128 amount;
        uint48 end;
        uint256 passId; // 0 = no pass deposited
    }

    mapping(address => Lock) public lockOf;
    mapping(address => Checkpoints.Trace208) private _power; // value = end << 160 | power
    Checkpoints.Trace208 private _total;

    event Locked(address indexed holder, uint256 amount, uint256 end, uint256 power);
    event PassDeposited(address indexed holder, uint256 passId);
    event Withdrawn(address indexed holder, uint256 amount, uint256 passId);

    error ZeroAmount();
    error BadDuration();
    error LockActive();
    error NoLock();
    error LockEnded();
    error AlreadyHasPass();
    error NotAccepted();
    error FutureLookup();

    constructor(IERC20 c4c_, IERC721 founderPass_) {
        c4c = c4c_;
        founderPass = founderPass_;
    }

    // ---------------------------------------------------------------- locking

    /// @notice Lock `amount` more C4C. A new lock ends `duration` from now; adding to a running lock keeps
    ///         its end unless `duration` asks for a later one.
    function lock(uint256 amount, uint256 duration) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        Lock storage l = lockOf[msg.sender];
        if (l.amount > 0 && l.end <= block.timestamp) revert LockEnded();
        uint256 end = _endFor(duration);
        if (end < l.end) end = l.end;
        c4c.safeTransferFrom(msg.sender, address(this), amount);
        l.amount += SafeCast.toUint128(amount);
        l.end = SafeCast.toUint48(end);
        _refresh(msg.sender);
    }

    /// @notice Push a running lock's end out to `duration` from now. Power is recalculated from now.
    function extend(uint256 duration) external {
        Lock storage l = lockOf[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (l.end <= block.timestamp) revert LockEnded();
        uint256 end = _endFor(duration);
        if (end <= l.end) revert BadDuration();
        l.end = SafeCast.toUint48(end);
        _refresh(msg.sender);
    }

    /// @notice Deposit a Founder Pass with your running lock for the 25% boost. It comes back on withdraw.
    function depositPass(uint256 passId) external nonReentrant {
        Lock storage l = lockOf[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (l.end <= block.timestamp) revert LockEnded();
        if (l.passId != 0) revert AlreadyHasPass();
        l.passId = passId;
        founderPass.safeTransferFrom(msg.sender, address(this), passId);
        _refresh(msg.sender);
        emit PassDeposited(msg.sender, passId);
    }

    /// @notice After the lock ends, take back the C4C and the pass.
    function withdraw() external nonReentrant {
        Lock memory l = lockOf[msg.sender];
        if (l.amount == 0) revert NoLock();
        if (l.end > block.timestamp) revert LockActive();
        delete lockOf[msg.sender];
        _write(msg.sender, 0, 0);
        c4c.safeTransfer(msg.sender, l.amount);
        if (l.passId != 0) founderPass.safeTransferFrom(address(this), msg.sender, l.passId);
        emit Withdrawn(msg.sender, l.amount, l.passId);
    }

    /// @dev Passes arrive only through depositPass.
    function onERC721Received(address operator, address, uint256, bytes calldata) external view returns (bytes4) {
        if (msg.sender != address(founderPass) || operator != address(this)) revert NotAccepted();
        return IERC721Receiver.onERC721Received.selector;
    }

    // ---------------------------------------------------------------- reads

    /// @notice What `amount` locked until `end` (with or without a pass) counts for, if locked now.
    function powerFor(uint256 amount, uint256 end, bool withPass) public view returns (uint256) {
        if (end <= block.timestamp) return 0;
        uint256 left = end - block.timestamp;
        if (left > MAX_LOCK) left = MAX_LOCK;
        uint256 p = amount + (amount * left) / MAX_LOCK;
        return withPass ? (p * PASS_BOOST_BPS) / BPS : p;
    }

    function clock() public view returns (uint48) {
        return uint48(block.timestamp);
    }

    // solhint-disable-next-line func-name-mixedcase
    function CLOCK_MODE() external pure returns (string memory) {
        return "mode=timestamp";
    }

    function getVotes(address account) external view returns (uint256) {
        return _unpack(_power[account].latest(), block.timestamp);
    }

    function getPastVotes(address account, uint256 timepoint) external view returns (uint256) {
        if (timepoint >= clock()) revert FutureLookup();
        return _unpack(_power[account].upperLookupRecent(SafeCast.toUint48(timepoint)), timepoint);
    }

    function getPastTotalSupply(uint256 timepoint) external view returns (uint256) {
        if (timepoint >= clock()) revert FutureLookup();
        return _total.upperLookupRecent(SafeCast.toUint48(timepoint));
    }

    /// @notice Each holder votes their own lock.
    function delegates(address account) external pure returns (address) {
        return account;
    }

    // ---------------------------------------------------------------- internals

    function _endFor(uint256 duration) private view returns (uint256) {
        if (duration < MIN_LOCK || duration > MAX_LOCK) revert BadDuration();
        return block.timestamp + duration;
    }

    function _refresh(address holder) private {
        Lock memory l = lockOf[holder];
        uint256 p = powerFor(l.amount, l.end, l.passId != 0);
        _write(holder, l.end, p);
        emit Locked(holder, l.amount, l.end, p);
    }

    function _write(address holder, uint256 end, uint256 power) private {
        uint256 before = _power[holder].latest() & type(uint160).max;
        _power[holder].push(clock(), SafeCast.toUint208((end << 160) | power));
        _total.push(clock(), SafeCast.toUint208(_total.latest() - before + power));
    }

    function _unpack(uint256 packed, uint256 at) private pure returns (uint256) {
        return (packed >> 160) > at ? packed & type(uint160).max : 0;
    }
}
