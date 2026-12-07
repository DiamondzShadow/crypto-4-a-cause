// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC4626} from "@openzeppelin/contracts/interfaces/IERC4626.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IYieldSink} from "../interfaces/IYieldSink.sol";

/// @title ERC4626YieldAdapter
/// @notice Wraps any ERC-4626 vault as an {IYieldSink}. Used for Morpho MetaMorpho
///         vaults (live on Polygon 137 and Arbitrum 42161), which are ERC-4626.
/// @dev    The adapter is owned by the StrategicReserve: only the owner (reserve) may
///         deposit/withdraw, and all withdrawn assets go to the owner. The adapter holds
///         the vault shares and reports the reserve's position via {totalAssets}.
///         Cause-Endowment Phase 1 (docs/CAUSE-ENDOWMENT-DESIGN.md §4.1, §4.5).
contract ERC4626YieldAdapter is IYieldSink, Ownable, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice The ERC-4626 vault this adapter deposits into (e.g. a Morpho vault).
    IERC4626 public immutable vault;

    /// @notice The underlying asset of the vault (e.g. USDC).
    IERC20 private immutable _asset;

    error AssetMismatch();

    /// @param vault_ The ERC-4626 vault to wrap.
    /// @param owner_ The StrategicReserve that owns this adapter.
    constructor(IERC4626 vault_, address owner_) Ownable(owner_) {
        vault = vault_;
        _asset = IERC20(vault_.asset());
    }

    /// @inheritdoc IYieldSink
    function asset() external view returns (IERC20) {
        return _asset;
    }

    /// @inheritdoc IYieldSink
    /// @dev Pulls `assets` from the owner, deposits into the vault, shares stay here.
    function deposit(uint256 assets) external onlyOwner nonReentrant returns (uint256 deployed) {
        _asset.safeTransferFrom(msg.sender, address(this), assets);
        _asset.forceApprove(address(vault), assets);
        vault.deposit(assets, address(this));
        return assets;
    }

    /// @inheritdoc IYieldSink
    /// @dev Withdraws exactly `assets` of underlying from the vault to the owner.
    function withdraw(uint256 assets) external onlyOwner nonReentrant returns (uint256 withdrawn) {
        vault.withdraw(assets, owner(), address(this));
        return assets;
    }

    /// @inheritdoc IYieldSink
    /// @dev Redeems all shares held by this adapter and sends the proceeds to the owner.
    function withdrawAll() external onlyOwner nonReentrant returns (uint256 withdrawn) {
        uint256 shares = vault.balanceOf(address(this));
        if (shares == 0) return 0;
        return vault.redeem(shares, owner(), address(this));
    }

    /// @inheritdoc IYieldSink
    function totalAssets() external view returns (uint256) {
        return vault.convertToAssets(vault.balanceOf(address(this)));
    }
}
