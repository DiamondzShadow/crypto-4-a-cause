// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {SafeCast} from "@openzeppelin/contracts/utils/math/SafeCast.sol";
import {ComplianceRegistry} from "./ComplianceRegistry.sol";

/// @title CauseRoyaltyShare
/// @notice The BACKER TRANCHE of one cause's IP, BRMG-patterned (docs/CAUSE-IP-DESIGN.md §3.3):
///         a restricted, dividend-paying ERC-20 that fractionalizes the slice of a Story IP
///         Asset's Royalty-Token earmarked for early backers. Net licensing royalty USDC is
///         {fund}ed by a keeper and split by the HYBRID CAPPED RULE:
///
///           • up to `recoupCap`: `backerBps` of each funding accrues pro-rata to current
///             holders (follow-the-holder, no per-funding snapshot), the rest goes to the cause;
///           • once backers have recouped `recoupCap`: 100% goes to the cause, forever.
///
///         Backers are launch funders with a FINITE, capped return — not perpetual rentiers —
///         which is what keeps a charity's cause-IP defensible. The tranche is still a security
///         (Howey) → holders are gated by {ComplianceRegistry} (ERC-1404); off by default,
///         counsel-gated per cause.
/// @dev    HARD RULES (from BRMG CatalogShare): the payout leg takes NO cut, has NO token
///         dependency, {claim} has no fee / no minimum holding, and funded dividend USDC is
///         NEVER admin-withdrawable ({rescue} cannot touch outstanding dividend obligations).
///         Phase A is keeper-driven and has no Story dependency; the Phase-B custody leg
///         (mintMirror / burnAndRelease against the locker) reuses {mint}/{burn}.
contract CauseRoyaltyShare is ERC20, AccessControl, ReentrancyGuard {
    using SafeERC20 for IERC20;
    using SafeCast for uint256;
    using SafeCast for int256;

    /// @dev Keeper that mints the carved backer allocation directly (no bridge).
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");
    /// @dev Keeper that bridges custody from the Story-side CauseShareLocker (mint/release).
    bytes32 public constant MESSENGER_ROLE = keccak256("MESSENGER_ROLE");
    /// @dev Keeper that funds net royalty USDC for distribution.
    bytes32 public constant FUNDER_ROLE = keccak256("FUNDER_ROLE");
    /// @dev May tune the recoupment split / cause sink.
    bytes32 public constant CONFIG_ROLE = keccak256("CONFIG_ROLE");

    /// @dev Fixed-point scale for the dividend accumulator (2**128 leaves ample headroom).
    uint256 internal constant MAGNITUDE = 2 ** 128;
    uint256 public constant MAX_BPS = 10_000;

    /// @notice Payout / dividend asset (USDC on Polygon, 6-dec).
    IERC20 public immutable usdc;
    /// @notice KYC / accreditation gate for holders.
    ComplianceRegistry public immutable compliance;

    // ── hybrid capped recoupment ──────────────────────────────────
    /// @notice Share of each {fund} routed to backers while recoupment is incomplete (bps).
    uint256 public backerBps;
    /// @notice Max cumulative USDC the backer tranche may ever receive.
    uint256 public recoupCap;
    /// @notice Cumulative USDC accrued to the backer tranche so far (<= recoupCap).
    uint256 public recoupPaid;
    /// @notice Receives the cause portion of every funding (endowment adapter / SplitRouter / charity).
    address public causeSink;

    // ── dividend accumulator (follow-the-holder) ──────────────────
    uint256 internal magnifiedDividendPerShare;
    mapping(address account => int256) internal magnifiedCorrections;
    mapping(address account => uint256) public withdrawnDividends;
    uint256 public totalDividendsDistributed; // == recoupPaid; tracked for the rescue floor
    uint256 public totalDividendsWithdrawn;
    uint256 public totalCauseRouted;

    /// @notice Bridge idempotency: a Story `ref` (keccak(causeRef, rtToken)) is minted once.
    mapping(bytes32 ref => bool) public mirrorMinted;

    event Funded(uint256 amount, uint256 backerCut, uint256 causeCut);
    event MirrorMinted(bytes32 indexed ref, address indexed to, uint256 amount);
    event BurnAndRelease(address indexed from, address indexed storyRecipient, uint256 amount);
    event DividendClaimed(address indexed account, uint256 amount);
    event CauseRouted(address indexed sink, uint256 amount);
    event BackerBpsSet(uint256 backerBps);
    event RecoupCapSet(uint256 recoupCap);
    event CauseSinkSet(address indexed sink);

    error ZeroAddress();
    error ZeroAmount();
    error BpsTooHigh();
    error CapBelowPaid(uint256 cap, uint256 paid);
    error NotCompliant(address account);
    error TransferRestricted(uint8 code);
    error NothingToClaim();
    error RescueExceedsFree(uint256 requested, uint256 free);
    error RefAlreadyMinted(bytes32 ref);

    constructor(
        string memory name_,
        string memory symbol_,
        IERC20 usdc_,
        ComplianceRegistry compliance_,
        address admin,
        address causeSink_,
        uint256 backerBps_,
        uint256 recoupCap_
    ) ERC20(name_, symbol_) {
        if (
            address(usdc_) == address(0) || address(compliance_) == address(0) || admin == address(0)
                || causeSink_ == address(0)
        ) revert ZeroAddress();
        if (backerBps_ > MAX_BPS) revert BpsTooHigh();
        usdc = usdc_;
        compliance = compliance_;
        causeSink = causeSink_;
        backerBps = backerBps_;
        recoupCap = recoupCap_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @dev Shares track the Story RT / USDC scale (6-dec).
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    // ---------------------------------------------------------------------
    // Share supply (carved backer allocation; Phase-B bridge reuses these)
    // ---------------------------------------------------------------------

    /// @notice Mint backer shares to a compliant holder. MINTER_ROLE (bridge/keeper) only.
    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        if (amount == 0) revert ZeroAmount();
        if (!compliance.canHold(to)) revert NotCompliant(to);
        _mint(to, amount);
    }

    /// @notice Burn the caller's own shares (local; no Story redemption signal).
    function burn(uint256 amount) external {
        if (amount == 0) revert ZeroAmount();
        _burn(msg.sender, amount);
    }

    /// @notice Bridge mint: mirror an `amount` of RT locked under `ref` on the Story-side
    ///         {CauseShareLocker}, 1:1. Idempotent per `ref`. MESSENGER_ROLE (keeper) only.
    function mintMirror(bytes32 ref, address to, uint256 amount) external onlyRole(MESSENGER_ROLE) {
        if (amount == 0) revert ZeroAmount();
        if (mirrorMinted[ref]) revert RefAlreadyMinted(ref);
        if (!compliance.canHold(to)) revert NotCompliant(to);
        mirrorMinted[ref] = true;
        _mint(to, amount);
        emit MirrorMinted(ref, to, amount);
    }

    /// @notice Redeem the underlying RT on Story: burns the caller's shares and signals the
    ///         keeper (via {BurnAndRelease}) to release `amount` of RT to `storyRecipient`
    ///         from the locker. 1:1 with the burned shares.
    function burnAndRelease(uint256 amount, address storyRecipient) external {
        if (amount == 0) revert ZeroAmount();
        if (storyRecipient == address(0)) revert ZeroAddress();
        // Redemption moves real value (RT) out of the restricted Polygon env back to Story, so
        // it must honor the compliance freeze just like {claim} and a transfer do.
        if ((compliance.status(msg.sender) & compliance.FROZEN()) != 0) revert NotCompliant(msg.sender);
        _burn(msg.sender, amount);
        emit BurnAndRelease(msg.sender, storyRecipient, amount);
    }

    // ---------------------------------------------------------------------
    // Payout leg — hybrid capped split
    // ---------------------------------------------------------------------

    /// @notice Fund net royalty USDC and split it backer/cause by the hybrid capped rule.
    /// @dev    Caller (FUNDER_ROLE) MUST have approved this contract for `amount`.
    function fund(uint256 amount) external onlyRole(FUNDER_ROLE) nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 balBefore = usdc.balanceOf(address(this));
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = usdc.balanceOf(address(this)) - balBefore;
        if (received == 0) revert ZeroAmount();

        uint256 supply = totalSupply();
        uint256 backerCut;
        // Backers only accrue if (a) shares exist to receive it and (b) the cap isn't reached.
        if (supply > 0) {
            uint256 remaining = recoupCap - recoupPaid; // invariant: recoupPaid <= recoupCap
            backerCut = (received * backerBps) / MAX_BPS;
            if (backerCut > remaining) backerCut = remaining;
        }
        uint256 causeCut = received - backerCut;

        if (backerCut > 0) {
            magnifiedDividendPerShare += (backerCut * MAGNITUDE) / supply;
            recoupPaid += backerCut;
            totalDividendsDistributed += backerCut;
        }
        if (causeCut > 0) {
            totalCauseRouted += causeCut;
            usdc.safeTransfer(causeSink, causeCut);
            emit CauseRouted(causeSink, causeCut);
        }
        emit Funded(received, backerCut, causeCut);
    }

    /// @notice Claim the caller's accrued (unwithdrawn) backer dividends in USDC.
    /// @dev    Frozen/sanctioned accounts cannot withdraw — claiming moves real funds, so it
    ///         must honor the compliance freeze just like a transfer does.
    function claim() external nonReentrant {
        if ((compliance.status(msg.sender) & compliance.FROZEN()) != 0) revert NotCompliant(msg.sender);
        uint256 amount = withdrawableDividendOf(msg.sender);
        if (amount == 0) revert NothingToClaim();
        withdrawnDividends[msg.sender] += amount;
        totalDividendsWithdrawn += amount;
        usdc.safeTransfer(msg.sender, amount);
        emit DividendClaimed(msg.sender, amount);
    }

    // ---------------------------------------------------------------------
    // Dividend views
    // ---------------------------------------------------------------------

    /// @notice Lifetime dividends credited to `account` (claimed + unclaimed).
    function accumulativeDividendOf(address account) public view returns (uint256) {
        int256 magnified = (magnifiedDividendPerShare * balanceOf(account)).toInt256()
            + magnifiedCorrections[account];
        return magnified.toUint256() / MAGNITUDE;
    }

    /// @notice Dividends `account` can claim right now.
    function withdrawableDividendOf(address account) public view returns (uint256) {
        return accumulativeDividendOf(account) - withdrawnDividends[account];
    }

    /// @notice USDC still owed to backers across all holders (claimed funds already left).
    function outstandingDividends() public view returns (uint256) {
        return totalDividendsDistributed - totalDividendsWithdrawn;
    }

    /// @notice Remaining USDC the backer tranche may still receive before flipping to cause-only.
    function recoupRemaining() external view returns (uint256) {
        return recoupCap - recoupPaid;
    }

    // ---------------------------------------------------------------------
    // Config
    // ---------------------------------------------------------------------

    function setBackerBps(uint256 newBps) external onlyRole(CONFIG_ROLE) {
        if (newBps > MAX_BPS) revert BpsTooHigh();
        backerBps = newBps;
        emit BackerBpsSet(newBps);
    }

    function setRecoupCap(uint256 newCap) external onlyRole(CONFIG_ROLE) {
        if (newCap < recoupPaid) revert CapBelowPaid(newCap, recoupPaid);
        recoupCap = newCap;
        emit RecoupCapSet(newCap);
    }

    function setCauseSink(address newSink) external onlyRole(CONFIG_ROLE) {
        if (newSink == address(0)) revert ZeroAddress();
        causeSink = newSink;
        emit CauseSinkSet(newSink);
    }

    /// @notice Rescue stray tokens. USDC is rescuable ONLY above outstanding dividend obligations,
    ///         so backers' funded dividends can never be pulled out from under them.
    function rescue(IERC20 token, address to, uint256 amount) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (to == address(0)) revert ZeroAddress();
        if (address(token) == address(usdc)) {
            uint256 owed = outstandingDividends();
            uint256 bal = usdc.balanceOf(address(this));
            uint256 free = bal > owed ? bal - owed : 0;
            if (amount > free) revert RescueExceedsFree(amount, free);
        }
        token.safeTransfer(to, amount);
    }

    // ---------------------------------------------------------------------
    // Transfer hook: ERC-1404 gate + dividend correction
    // ---------------------------------------------------------------------

    function _update(address from, address to, uint256 value) internal override {
        // Gate holder<->holder transfers (mint `from==0` and burn `to==0` are exempt).
        if (from != address(0) && to != address(0)) {
            uint8 code = compliance.detectTransferRestriction(from, to, value);
            if (code != 0) revert TransferRestricted(code);
        }
        super._update(from, to, value);

        // Keep accrued dividends with whoever held the shares while they accrued.
        int256 correction = (magnifiedDividendPerShare * value).toInt256();
        if (from != address(0)) magnifiedCorrections[from] += correction;
        if (to != address(0)) magnifiedCorrections[to] -= correction;
    }
}
