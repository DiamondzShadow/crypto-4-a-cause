// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {IYieldSink} from "./interfaces/IYieldSink.sol";

/// @dev Minimal view used to verify a sink is reserve-restricted at registration time.
interface IReserveOwnable {
    function owner() external view returns (address);
}

/// @title StrategicReserve
/// @notice Cause-Endowment corpus: custodies USDC-class assets, deploys idle corpus into
///         yield venues ({IYieldSink} / ERC-4626 such as Morpho), and enforces the
///         "preserve principal, spend yield" rule via a principal high-water mark.
/// @dev    Phase 1 of docs/CAUSE-ENDOWMENT-DESIGN.md (§4). NO IP-NFT and NO governance
///         in this phase — distribution is admin/keeper-gated until the EpochDistributor
///         + Governor land in later phases.
///
///         Accounting invariants:
///           - `principal` only ever increases on {contribute} and is NEVER reduced by
///             {distributeYield}; the corpus is never sold to fund grants.
///           - distributable = totalAssets() - principal  (realized yield only, floored at 0)
///           - totalAssets() = idle balance held here + Σ sink.totalAssets()
contract StrategicReserve is AccessControl, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    bytes32 public constant KEEPER_ROLE = keccak256("KEEPER_ROLE");
    bytes32 public constant DISTRIBUTOR_ROLE = keccak256("DISTRIBUTOR_ROLE");

    /// @notice The corpus asset (e.g. USDC). All accounting is denominated in this token.
    IERC20 public immutable asset;

    /// @notice High-water mark of contributed principal. Never decreased by distributions.
    uint256 public principal;

    /// @notice Registered yield venues the keeper may deploy idle corpus into.
    IYieldSink[] public sinks;
    mapping(address sink => bool) public isSink;

    event Contributed(address indexed from, uint256 amount, uint256 newPrincipal);
    event PrincipalWrittenDown(uint256 oldPrincipal, uint256 newPrincipal);
    event SinkAdded(address indexed sink);
    event SinkRemoved(address indexed sink);
    event DeployedToSink(address indexed sink, uint256 amount);
    event RecalledFromSink(address indexed sink, uint256 amount);
    event YieldDistributed(address indexed to, uint256 amount);

    error ZeroAddress();
    error ZeroAmount();
    error NotASink();
    error SinkAlreadyAdded();
    error SinkAssetMismatch();
    error SinkNotReserveOwned();
    error SinkNotEmpty();
    error InsufficientIdle(uint256 requested, uint256 idle);
    error ExceedsDistributable(uint256 requested, uint256 distributable);
    error InvalidWriteDown(uint256 requested, uint256 current);

    /// @param asset_ The corpus asset (USDC).
    /// @param admin  The DEFAULT_ADMIN_ROLE holder (a BRMG-style Safe in production).
    constructor(IERC20 asset_, address admin) {
        if (address(asset_) == address(0) || admin == address(0)) revert ZeroAddress();
        asset = asset_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    // ---------------------------------------------------------------------
    // Contributions (principal in)
    // ---------------------------------------------------------------------

    /// @notice Contribute principal to the corpus. Pulls `amount` of `asset` from the
    ///         caller and raises the principal high-water mark. Callable by anyone
    ///         (e.g. the SplitRouter's reserve cut, or a direct grant).
    /// @dev    Caller MUST have approved this contract for `amount`.
    function contribute(uint256 amount) external nonReentrant whenNotPaused {
        if (amount == 0) revert ZeroAmount();
        // Credit principal by tokens ACTUALLY received, not the requested amount, so a
        // fee-on-transfer / deflationary asset can't desync the principal high-water mark
        // from totalAssets() (which would suppress distributable yield).
        uint256 balBefore = asset.balanceOf(address(this));
        asset.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = asset.balanceOf(address(this)) - balBefore;
        if (received == 0) revert ZeroAmount();
        principal += received;
        emit Contributed(msg.sender, received, principal);
    }

    /// @notice Recognize a permanent, documented loss by writing the principal high-water
    ///         mark DOWN to `newPrincipal`. Without this, a venue loss drops totalAssets()
    ///         below `principal` and strands {distributableYield} at 0 forever — even real
    ///         new yield stays locked until the entire lost amount is replenished.
    /// @dev    DEFAULT_ADMIN_ROLE (a production Safe + counsel) only. Strictly decreasing:
    ///         principal can ONLY rise via {contribute}. This does not expand admin power
    ///         beyond the existing sink/role control surface the admin already holds.
    function writeDownPrincipal(uint256 newPrincipal) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (newPrincipal >= principal) revert InvalidWriteDown(newPrincipal, principal);
        uint256 old = principal;
        principal = newPrincipal;
        emit PrincipalWrittenDown(old, newPrincipal);
    }

    // ---------------------------------------------------------------------
    // Yield-venue management (keeper-gated)
    // ---------------------------------------------------------------------

    /// @notice Register a yield venue. Admin only.
    function addSink(IYieldSink sink) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (address(sink) == address(0)) revert ZeroAddress();
        if (isSink[address(sink)]) revert SinkAlreadyAdded();
        if (address(sink.asset()) != address(asset)) revert SinkAssetMismatch();
        // A sink MUST be reserve-restricted: only this reserve may deposit/withdraw and
        // withdrawals must return here. Enforce it at registration so a misconfigured or
        // third-party-controlled venue can't be wired in and drained once funds are deployed.
        try IReserveOwnable(address(sink)).owner() returns (address sinkOwner) {
            if (sinkOwner != address(this)) revert SinkNotReserveOwned();
        } catch {
            revert SinkNotReserveOwned();
        }
        isSink[address(sink)] = true;
        sinks.push(sink);
        emit SinkAdded(address(sink));
    }

    /// @notice Deregister a yield venue. Requires the sink to be fully recalled first so
    ///         its assets stop counting toward totalAssets(). Admin only.
    function removeSink(IYieldSink sink) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _removeSink(sink, false);
    }

    /// @notice Deregister a yield venue, optionally FORCE-removing a broken sink whose
    ///         `totalAssets()` reverts or can't be drained to zero (e.g. a compromised,
    ///         paused, or oracle-failed venue). A reverting sink would otherwise brick the
    ///         reserve, since {totalAssets} and {distributeYield} loop over every sink.
    ///         Force-removal writes off the stranded position WITHOUT reducing `principal`;
    ///         follow up with {writeDownPrincipal} to recognize the realized loss. Admin only.
    function removeSink(IYieldSink sink, bool force) external onlyRole(DEFAULT_ADMIN_ROLE) {
        _removeSink(sink, force);
    }

    function _removeSink(IYieldSink sink, bool force) internal {
        if (!isSink[address(sink)]) revert NotASink();
        if (!force && sink.totalAssets() != 0) revert SinkNotEmpty();
        isSink[address(sink)] = false;
        uint256 len = sinks.length;
        for (uint256 i = 0; i < len; i++) {
            if (address(sinks[i]) == address(sink)) {
                sinks[i] = sinks[len - 1];
                sinks.pop();
                break;
            }
        }
        emit SinkRemoved(address(sink));
    }

    /// @notice Deploy idle corpus into a registered yield venue. Keeper only.
    function deployToSink(IYieldSink sink, uint256 amount)
        external
        onlyRole(KEEPER_ROLE)
        nonReentrant
        whenNotPaused
    {
        if (!isSink[address(sink)]) revert NotASink();
        if (amount == 0) revert ZeroAmount();
        uint256 idle = asset.balanceOf(address(this));
        if (amount > idle) revert InsufficientIdle(amount, idle);
        asset.forceApprove(address(sink), amount);
        sink.deposit(amount);
        emit DeployedToSink(address(sink), amount);
    }

    /// @notice Recall corpus from a yield venue back to idle. Keeper only.
    function recallFromSink(IYieldSink sink, uint256 amount)
        external
        onlyRole(KEEPER_ROLE)
        nonReentrant
    {
        if (!isSink[address(sink)]) revert NotASink();
        if (amount == 0) revert ZeroAmount();
        sink.withdraw(amount);
        emit RecalledFromSink(address(sink), amount);
    }

    /// @notice Recall a sink's ENTIRE position back to idle, redeeming all of its shares.
    ///         Keeper only.
    /// @dev    Avoids the rounding-dust trap where {recallFromSink} with an exact `amount`
    ///         leaves ~1 wei stranded in an ERC-4626 venue, which would keep
    ///         `sink.totalAssets() != 0` and permanently block {removeSink}.
    function recallAllFromSink(IYieldSink sink) external onlyRole(KEEPER_ROLE) nonReentrant {
        if (!isSink[address(sink)]) revert NotASink();
        uint256 withdrawn = sink.withdrawAll();
        emit RecalledFromSink(address(sink), withdrawn);
    }

    // ---------------------------------------------------------------------
    // Distribution (yield only — principal is preserved)
    // ---------------------------------------------------------------------

    /// @notice Distribute realized yield to a recipient. NEVER touches principal.
    /// @dev    Requires `amount <= distributableYield()` AND `amount <= idle balance`.
    ///         The keeper must {recallFromSink} enough to cover the payout first.
    ///         In later phases the EpochDistributor (governance-weighted) holds
    ///         DISTRIBUTOR_ROLE; in Phase 1 it is an admin/keeper operation.
    function distributeYield(address to, uint256 amount)
        external
        onlyRole(DISTRIBUTOR_ROLE)
        nonReentrant
        whenNotPaused
    {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        uint256 distributable = distributableYield();
        if (amount > distributable) revert ExceedsDistributable(amount, distributable);
        uint256 idle = asset.balanceOf(address(this));
        if (amount > idle) revert InsufficientIdle(amount, idle);
        asset.safeTransfer(to, amount);
        emit YieldDistributed(to, amount);
    }

    // ---------------------------------------------------------------------
    // Views (backing metric — repurposes the TokenTracker panel, §4.4)
    // ---------------------------------------------------------------------

    /// @notice Total corpus value: idle balance held here plus value across all sinks.
    function totalAssets() public view returns (uint256 total) {
        total = asset.balanceOf(address(this));
        uint256 len = sinks.length;
        for (uint256 i = 0; i < len; i++) {
            total += sinks[i].totalAssets();
        }
    }

    /// @notice Reserve net asset value, in `asset` terms. Numerator of "backing per C4C".
    function reserveNetAssetValue() external view returns (uint256) {
        return totalAssets();
    }

    /// @notice Realized yield available to distribute without touching principal.
    function distributableYield() public view returns (uint256) {
        uint256 total = totalAssets();
        return total > principal ? total - principal : 0;
    }

    /// @notice Number of registered yield venues.
    function sinkCount() external view returns (uint256) {
        return sinks.length;
    }

    // ---------------------------------------------------------------------
    // Pause
    // ---------------------------------------------------------------------

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
