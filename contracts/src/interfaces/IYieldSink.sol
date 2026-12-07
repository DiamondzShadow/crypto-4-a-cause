// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// @title IYieldSink
/// @notice Minimal abstraction over a yield venue (e.g. an ERC-4626 vault such as a
///         Morpho MetaMorpho vault) that the StrategicReserve deploys idle corpus into.
///         The sink custodies the position on the reserve's behalf and reports the
///         current asset value attributable to the reserve.
/// @dev    Phase 1 of the Cause-Endowment design (docs/CAUSE-ENDOWMENT-DESIGN.md §4.5).
///         Adapters reuse the `IYieldSink` shape from TemplatePresaleV2.
interface IYieldSink {
    /// @notice The underlying ERC-20 asset this sink accepts and returns (e.g. USDC).
    function asset() external view returns (IERC20);

    /// @notice Pull `assets` of the underlying from the caller and deploy into the venue.
    /// @dev    Caller MUST have approved this sink for `assets` of `asset()`.
    /// @return deployed The amount of underlying actually deployed.
    function deposit(uint256 assets) external returns (uint256 deployed);

    /// @notice Withdraw exactly `assets` of the underlying from the venue back to the caller.
    /// @return withdrawn The amount of underlying actually sent to the caller.
    function withdraw(uint256 assets) external returns (uint256 withdrawn);

    /// @notice Withdraw the sink's entire position back to the caller.
    /// @return withdrawn The amount of underlying sent to the caller.
    function withdrawAll() external returns (uint256 withdrawn);

    /// @notice Current value, in underlying asset terms, of the position this sink holds.
    function totalAssets() external view returns (uint256);
}
