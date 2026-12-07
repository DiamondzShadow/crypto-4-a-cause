// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title GrantPool
/// @notice Custodies the Community Grant Pool (USDC on Polygon) funded by protocol income —
///         C4C trading fees, Strategic Reserve yield, and Cause-IP royalties. Only a holder of
///         SPENDER_ROLE (the EpochDistributor) may disburse, and only to an address the
///         distributor has already validated as an eligible charity. Anyone may fund it.
/// @dev    Phase 2 of docs/GOVERNANCE-DESIGN.md. Deliberately dumb: it holds funds and lets the
///         distributor pull. All allocation logic + eligibility live in the EpochDistributor,
///         which is driven by the GrantGovernor vote.
contract GrantPool is AccessControl {
    using SafeERC20 for IERC20;

    bytes32 public constant SPENDER_ROLE = keccak256("SPENDER_ROLE");

    /// @notice The pool asset (e.g. USDC). All grants are denominated in this token.
    IERC20 public immutable asset;

    event Disbursed(address indexed to, uint256 amount, address indexed spender);

    error ZeroAddress();
    error ZeroAmount();

    /// @param asset_ The pool asset (USDC).
    /// @param admin  DEFAULT_ADMIN_ROLE holder (a production Safe). Grants SPENDER_ROLE to the
    ///               EpochDistributor after deploy.
    constructor(IERC20 asset_, address admin) {
        if (address(asset_) == address(0) || admin == address(0)) revert ZeroAddress();
        asset = asset_;
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// @notice Disburse `amount` of the pool asset to `to`. SPENDER_ROLE (EpochDistributor) only.
    /// @dev    The distributor is responsible for eligibility + allocation math; the pool only
    ///         enforces that the spender is authorized.
    function disburse(address to, uint256 amount) external onlyRole(SPENDER_ROLE) {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        asset.safeTransfer(to, amount);
        emit Disbursed(to, amount, msg.sender);
    }

    /// @notice Current pool balance available to grant this epoch.
    function balance() external view returns (uint256) {
        return asset.balanceOf(address(this));
    }
}
