// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IYieldSink} from "../../src/interfaces/IYieldSink.sol";

/// @notice A sink that can be flipped to revert on totalAssets(), simulating a compromised,
///         paused, or oracle-failed yield venue. Used to prove a broken sink can be
///         force-removed and does not permanently brick the reserve's totalAssets() loop.
contract RevertingSink is IYieldSink {
    IERC20 private immutable _asset;
    address public immutable owner; // reserve, to satisfy addSink's reserve-owned check
    bool public broken;

    constructor(IERC20 asset_, address owner_) {
        _asset = asset_;
        owner = owner_;
    }

    function setBroken(bool b) external {
        broken = b;
    }

    function asset() external view returns (IERC20) {
        return _asset;
    }

    function deposit(uint256 assets) external returns (uint256) {
        _asset.transferFrom(msg.sender, address(this), assets);
        return assets;
    }

    function withdraw(uint256) external pure returns (uint256) {
        revert("sink: withdraw blocked");
    }

    function withdrawAll() external pure returns (uint256) {
        revert("sink: withdrawAll blocked");
    }

    function totalAssets() external view returns (uint256) {
        if (broken) revert("sink: oracle down");
        return _asset.balanceOf(address(this));
    }
}
