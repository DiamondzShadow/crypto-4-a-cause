// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {DonationRouter, ISanctionsList} from "../src/DonationRouter.sol";

interface ISafe {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
}

/// @notice Polygon: USDC donations through the router send 2.5% to the treasury Safe.
///         The Safe is both admin and treasury; the deployer keeps no role. Sanctioned wallets are refused.
///   forge script script/DeployDonationRouterPolygon.s.sol --rpc-url polygon --broadcast --private-key $PRIVATE_KEY
contract DeployDonationRouterPolygon is Script {
    /// Admin and fee treasury: the Safe at the address used on HyperEVM, OP and Avalanche (deterministic
    /// deploy). Not the older Polygon Safe 0xdF46A5083C01C82b2e70fF97E9cf27fC80000851, which the owner retired
    /// for new contracts on 2026-12-03. Add the Trezor as co-owner before fees arrive, as on the other Safes.
    address constant SAFE = 0x6052C6559eD5e5CbE74Ac0D42205Ad4A1CFBEd43;
    /// Native USDC on Polygon.
    address constant USDC = 0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359;
    /// 2.5% (owner, 2026-12-03).
    uint256 constant FEE_BPS = 250;
    /// Chainalysis sanctions oracle on Polygon.
    address constant SANCTIONS = 0x40C57923924B5c5c5455c48D93317139ADDaC8fb;

    function run() external returns (DonationRouter router) {
        require(block.chainid == 137, "Polygon only");
        require(SAFE.code.length > 0 && ISafe(SAFE).getThreshold() > 0, "SAFE is not a Safe");
        vm.startBroadcast();
        router = new DonationRouter(IERC20(USDC), SAFE, SAFE, FEE_BPS, ISanctionsList(SANCTIONS));
        vm.stopBroadcast();
        console2.log("DonationRouter", address(router));
    }
}
