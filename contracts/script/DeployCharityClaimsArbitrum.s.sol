// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISanctionsList} from "../src/DonationRouter.sol";
import {CharityClaims, IC4CLockView} from "../src/CharityClaims.sol";

interface ISafe {
    function getThreshold() external view returns (uint256);
}

/// @notice Arbitrum One: USDC gifts wait in CharityClaims until the charity claims them. 2.5% fee, or 2% for a
///         charity with 1,000,000 C4C in a running C4CLock lock (owner, 2026-12-06). The Arbitrum Safe is admin and
///         treasury; the deployer keeps no role.
///   forge script script/DeployCharityClaimsArbitrum.s.sol --rpc-url <arbitrum rpc> --broadcast --private-key $PRIVATE_KEY
contract DeployCharityClaimsArbitrum is Script {
    /// The Arbitrum Safe that already administers the C4C token, its migration and the Founder Pass.
    address constant SAFE = 0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363;
    /// Native USDC on Arbitrum One.
    address constant USDC = 0xaf88d065e77c8cC2239327C5EDb3A432268e5831;
    /// C4CLock on Arbitrum (locks the new C4C 0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D).
    address constant LOCK = 0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8;
    /// Chainalysis sanctions oracle (same address on Arbitrum).
    address constant SANCTIONS = 0x40C57923924B5c5c5455c48D93317139ADDaC8fb;
    uint256 constant FEE_BPS = 250;
    uint256 constant DISCOUNT_FEE_BPS = 200;
    uint256 constant DISCOUNT_MIN_LOCKED = 1_000_000e18;

    function run() external returns (CharityClaims claims) {
        require(block.chainid == 42161, "Arbitrum One only");
        require(SAFE.code.length > 0 && ISafe(SAFE).getThreshold() > 0, "SAFE is not a Safe");
        require(LOCK.code.length > 0 && USDC.code.length > 0 && SANCTIONS.code.length > 0, "missing contract");
        vm.startBroadcast();
        claims = new CharityClaims(
            IERC20(USDC), IC4CLockView(LOCK), SAFE, SAFE, FEE_BPS, DISCOUNT_FEE_BPS, DISCOUNT_MIN_LOCKED, ISanctionsList(SANCTIONS)
        );
        vm.stopBroadcast();
        console2.log("CharityClaims", address(claims));
    }
}
