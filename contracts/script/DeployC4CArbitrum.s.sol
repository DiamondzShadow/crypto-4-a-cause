// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {C4C} from "../src/token/C4C.sol";
import {C4CMigration} from "../src/token/C4CMigration.sol";
import {C4CDeployer} from "../src/token/C4CDeployer.sol";

interface ISafe {
    function getThreshold() external view returns (uint256);
    function getOwners() external view returns (address[] memory);
}

/// @notice Deploy the new C4C and its migration contract on Arbitrum One.
///
///         The deployer ends with no role on either contract: the token's admin and the migration's
///         admin are the Arbitrum Safe from the first block, and the token's only minter is the
///         migration contract. Both are created in a single transaction.
///
///         Nothing is minted here and no allocation is set. Afterwards the Safe calls
///         `setAllocation(root, total)` and then `open()` on the migration contract.
///
///         Simulate:  forge script script/DeployC4CArbitrum.s.sol --rpc-url $ARBITRUM_RPC_URL --sender <deployer>
///         Send:      add --broadcast and a signer.
contract DeployC4CArbitrum is Script {
    /// Arbitrum Safe (Trezor + deployer, threshold 1), verified on-chain 2026-12-03.
    address constant SAFE = 0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363;

    function run() external returns (C4C token, C4CMigration migration) {
        require(block.chainid == 42161, "Arbitrum One only");
        require(SAFE.code.length > 0, "SAFE has no code");
        require(ISafe(SAFE).getThreshold() > 0, "SAFE is not a Safe");

        address deployer = msg.sender;

        // One transaction creates both contracts (see C4CDeployer), so the deploying account's other
        // activity cannot come between them.
        vm.startBroadcast();
        C4CDeployer d = new C4CDeployer(SAFE);
        vm.stopBroadcast();
        token = d.token();
        migration = d.migration();

        require(token.hasRole(token.MINTER_ROLE(), address(migration)), "migration is not the minter");
        require(token.hasRole(token.DEFAULT_ADMIN_ROLE(), SAFE), "Safe is not the token admin");
        require(migration.hasRole(migration.DEFAULT_ADMIN_ROLE(), SAFE), "Safe is not the migration admin");
        require(!token.hasRole(token.DEFAULT_ADMIN_ROLE(), deployer) && !token.hasRole(token.MINTER_ROLE(), deployer), "deployer kept a role");
        require(token.totalSupply() == 0, "supply must start at zero");

        console2.log("C4C token      ", address(token));
        console2.log("C4C migration  ", address(migration));
        console2.log("admin (Safe)   ", SAFE);
    }
}
