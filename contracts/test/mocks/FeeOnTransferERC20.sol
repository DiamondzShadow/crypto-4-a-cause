// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice ERC-20 that burns a fixed bps fee on every transfer, so the recipient receives
///         less than `amount`. Used to prove StrategicReserve credits principal by tokens
///         actually received, not the requested amount.
contract FeeOnTransferERC20 is ERC20 {
    uint256 public immutable feeBps; // e.g. 100 = 1%

    constructor(uint256 feeBps_) ERC20("Fee Token", "FEE") {
        feeBps = feeBps_;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from == address(0) || to == address(0) || feeBps == 0) {
            super._update(from, to, value);
            return;
        }
        uint256 fee = (value * feeBps) / 10_000;
        super._update(from, address(0), fee); // burn the fee
        super._update(from, to, value - fee);
    }
}
