// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {C4CFounderPass} from "../src/C4CFounderPass.sol";
import {C4CLock} from "../src/C4CLock.sol";

interface ISafe {
    function getThreshold() external view returns (uint256);
}

/// @notice Arbitrum: mints all 70 founder passes in one transaction, one per 2023 edition.
///         Outside holders of the 2023 NFTs (OpenSea owners, checked 2026-12-03) get theirs; the rest go
///         to the Safe to award to early donors and charities. The Safe is the only admin.
///         Also deploys C4CLock (lock C4C for votes and benefits; no admin, no rewards) on the new C4C.
///   forge script script/DeployFoundersAndLockArbitrum.s.sol --rpc-url arbitrum --broadcast --private-key $PRIVATE_KEY
contract DeployFoundersAndLockArbitrum is Script {
    address constant SAFE = 0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363;
    /// The new C4C on Arbitrum.
    address constant C4C = 0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D;
    uint8 constant LIONS_MANE = 0;
    uint8 constant CRYPTO_VAL = 1;
    uint8 constant AFRICAID = 2;
    uint8 constant COLLECTIVE = 3;

    function run() external returns (C4CFounderPass pass, C4CLock locker) {
        require(block.chainid == 42161, "Arbitrum only");
        require(SAFE.code.length > 0 && ISafe(SAFE).getThreshold() > 0, "SAFE is not a Safe");
        require(C4C.code.length > 0, "C4C missing");
        (address[] memory to, uint8[] memory tiers) = recipients();
        vm.startBroadcast();
        pass = new C4CFounderPass(SAFE, "https://crypto4ac.com/founders/", to, tiers);
        locker = new C4CLock(IERC20(C4C), pass);
        vm.stopBroadcast();
        console2.log("C4CFounderPass", address(pass), "passes", to.length);
        console2.log("C4CLock", address(locker));
    }

    /// 2023 editions: Lions Mane 44 (29 + 15), Crypto Val 18, AfricAid 5, Causes Collective 3 = 70.
    function recipients() public pure returns (address[] memory to, uint8[] memory tiers) {
        to = new address[](70);
        tiers = new uint8[](70);
        uint256 i;
        // Outside holders, all Lions Mane.
        (to[i], tiers[i++]) = (0xCD2F087EA682Beb4541C1654222ab4A1611BC610, LIONS_MANE);
        (to[i], tiers[i++]) = (0xCD2F087EA682Beb4541C1654222ab4A1611BC610, LIONS_MANE);
        (to[i], tiers[i++]) = (0x2407B9b56f52E3f5AEfc4Ab69Bd7B269702E6905, LIONS_MANE);
        (to[i], tiers[i++]) = (0x96e0B627454cE3b8C55C6d36b5FCBb13849Dc297, LIONS_MANE);
        (to[i], tiers[i++]) = (0x3e8ea88bA0D84D18603cDce3ae2c8867EfC50432, LIONS_MANE);
        // The rest to the Safe as reward stock.
        for (uint256 n; n < 39; ++n) (to[i], tiers[i++]) = (SAFE, LIONS_MANE);
        for (uint256 n; n < 18; ++n) (to[i], tiers[i++]) = (SAFE, CRYPTO_VAL);
        for (uint256 n; n < 5; ++n) (to[i], tiers[i++]) = (SAFE, AFRICAID);
        for (uint256 n; n < 3; ++n) (to[i], tiers[i++]) = (SAFE, COLLECTIVE);
        require(i == 70, "count");
    }
}
