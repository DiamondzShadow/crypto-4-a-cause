// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {StrategicReserve} from "./StrategicReserve.sol";

/// @title SplitRouter
/// @notice Receives donations and splits each one between the recipient charity and the
///         StrategicReserve endowment by a configurable basis-point cut.
/// @dev    Cause-Endowment Phase 1 (docs/CAUSE-ENDOWMENT-DESIGN.md §4.5). Token-agnostic
///         on a single configured `token` that MUST equal `reserve.asset()` so the
///         reserve-cut accounting stays coherent (e.g. USDC). C4C→USDC conversion (via the
///         reserve-owned DODO pool, §4.2) is handled upstream and is out of Phase-1 scope.
contract SplitRouter is AccessControl, ReentrancyGuard, Pausable {
    using SafeERC20 for IERC20;

    bytes32 public constant CONFIG_ROLE = keccak256("CONFIG_ROLE");

    uint256 public constant BPS_DENOMINATOR = 10_000;
    /// @notice Hard ceiling on the reserve cut (50%) so the charity always gets the majority.
    uint256 public constant MAX_RESERVE_BPS = 5_000;

    /// @notice The donation token. MUST equal `reserve.asset()`.
    IERC20 public immutable token;

    /// @notice The endowment corpus that receives the reserve cut.
    StrategicReserve public immutable reserve;

    /// @notice Portion of each donation routed to the reserve, in basis points.
    uint256 public reserveBps;

    event ReserveBpsUpdated(uint256 oldBps, uint256 newBps);
    event Donated(
        address indexed donor,
        address indexed charity,
        uint256 total,
        uint256 charityAmount,
        uint256 reserveAmount
    );

    error ZeroAddress();
    error ZeroAmount();
    error ReserveBpsTooHigh(uint256 bps, uint256 max);
    error AssetMismatch();

    /// @param reserve_     The StrategicReserve to fund.
    /// @param admin        DEFAULT_ADMIN_ROLE + CONFIG_ROLE holder (a Safe in production).
    /// @param reserveBps_  Initial reserve cut in bps (<= MAX_RESERVE_BPS).
    constructor(StrategicReserve reserve_, address admin, uint256 reserveBps_) {
        if (address(reserve_) == address(0) || admin == address(0)) revert ZeroAddress();
        if (reserveBps_ > MAX_RESERVE_BPS) revert ReserveBpsTooHigh(reserveBps_, MAX_RESERVE_BPS);
        reserve = reserve_;
        token = reserve_.asset();
        reserveBps = reserveBps_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(CONFIG_ROLE, admin);
    }

    /// @notice Update the reserve cut. CONFIG_ROLE only.
    function setReserveBps(uint256 newBps) external onlyRole(CONFIG_ROLE) {
        if (newBps > MAX_RESERVE_BPS) revert ReserveBpsTooHigh(newBps, MAX_RESERVE_BPS);
        emit ReserveBpsUpdated(reserveBps, newBps);
        reserveBps = newBps;
    }

    /// @notice Donate `amount` of `token` to `charity`; `reserveBps` is routed to the
    ///         endowment, the remainder goes to the charity.
    /// @dev    Caller MUST have approved this router for `amount`. Funds are pulled here
    ///         then forwarded so the split is atomic and no dust is stranded.
    function donate(address charity, uint256 amount) external nonReentrant whenNotPaused {
        if (charity == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();

        token.safeTransferFrom(msg.sender, address(this), amount);

        uint256 reserveAmount = (amount * reserveBps) / BPS_DENOMINATOR;
        uint256 charityAmount = amount - reserveAmount;

        if (reserveAmount > 0) {
            token.forceApprove(address(reserve), reserveAmount);
            reserve.contribute(reserveAmount);
        }
        if (charityAmount > 0) {
            token.safeTransfer(charity, charityAmount);
        }

        emit Donated(msg.sender, charity, amount, charityAmount, reserveAmount);
    }

    function pause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _pause();
    }

    function unpause() external onlyRole(DEFAULT_ADMIN_ROLE) {
        _unpause();
    }
}
