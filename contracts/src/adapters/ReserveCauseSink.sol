// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @dev Minimal view of the Phase-1 endowment corpus this sink feeds.
interface IStrategicReserveLike {
    function contribute(uint256 amount) external;
    function asset() external view returns (IERC20);
}

/// @title ReserveCauseSink
/// @notice Cause-portion sink that pushes accumulated USDC from {CauseRoyaltyShare} into the
///         {StrategicReserve} endowment corpus (PR #5), growing perpetual principal.
/// @dev    docs/CAUSE-IP-DESIGN.md §3.5. CauseRoyaltyShare just transfers the cause cut here;
///         {sweep} is permissionless (a keeper calls it) and deposits the held balance into the
///         reserve via contribute(). Decouples the share from the concrete endowment — any
///         address can be a causeSink; this one happens to route onward.
contract ReserveCauseSink {
    using SafeERC20 for IERC20;

    IStrategicReserveLike public immutable reserve;
    IERC20 public immutable asset;

    event Swept(uint256 amount);

    error ZeroAddress();

    constructor(IStrategicReserveLike reserve_) {
        if (address(reserve_) == address(0)) revert ZeroAddress();
        reserve = reserve_;
        asset = reserve_.asset();
    }

    /// @notice Deposit all USDC held here into the endowment corpus. Permissionless (keeper).
    /// @return amount The amount contributed (0 if nothing to sweep).
    function sweep() external returns (uint256 amount) {
        amount = asset.balanceOf(address(this));
        if (amount == 0) return 0;
        asset.forceApprove(address(reserve), amount);
        reserve.contribute(amount);
        emit Swept(amount);
    }
}
