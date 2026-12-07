// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {MockERC20} from "../test/mocks/MockERC20.sol";
import {C4CVotesMock} from "../src/governance/C4CVotesMock.sol";
import {GrantPool} from "../src/governance/GrantPool.sol";
import {EpochDistributor} from "../src/governance/EpochDistributor.sol";
import {GrantGovernor, IIdentityRegistry} from "../src/governance/GrantGovernor.sol";

/// @title DeployGovernanceAmoy
/// @notice TESTNET prototype deploy for the C4C grant-governance stack on Polygon Amoy (80002).
///         See docs/GOVERNANCE-DESIGN.md. Deploys mock USDC + mock C4C votes so the full loop can
///         be exercised without touching mainnet C4C. NOT for mainnet — mainnet is counsel-gated
///         (would use the real C4C token + real USDC + a production Safe, no mocks).
///
/// Usage:
///   DEPLOYER_KEY=0x... forge script script/DeployGovernanceAmoy.s.sol \
///     --rpc-url $AMOY_RPC_URL --broadcast
contract DeployGovernanceAmoy is Script {
    // Demo-fast governance params (Amoy ~2s blocks). Tune for production.
    uint48 constant VOTING_DELAY = 1; // blocks
    uint32 constant VOTING_PERIOD = 300; // blocks (~10 min)
    uint256 constant PROPOSAL_THRESHOLD = 0;
    uint256 constant QUORUM_SQRT = 1e9; // absolute quorum in sqrt-weighted units
    uint256 constant VOTE_CAP = 5e10; // per-voter post-sqrt cap (0 = uncapped)
    uint256 constant TIMELOCK_DELAY = 60; // seconds (demo)

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);

        // 1. Mock assets (testnet only).
        MockERC20 usdc = new MockERC20("Test USDC", "tUSDC", 6);
        C4CVotesMock votes = new C4CVotesMock();

        // 2. Timelock — deployer is temporary admin to wire roles, then renounces.
        address[] memory none = new address[](0);
        TimelockController timelock = new TimelockController(TIMELOCK_DELAY, none, none, deployer);

        // 3. Governor.
        GrantGovernor gov = new GrantGovernor(
            IVotes(address(votes)),
            timelock,
            VOTING_DELAY,
            VOTING_PERIOD,
            PROPOSAL_THRESHOLD,
            QUORUM_SQRT,
            VOTE_CAP,
            IIdentityRegistry(address(0)) // testnet: no identity gate
        );

        // 4. Pool + distributor. deployer holds admin/curator on testnet (a Safe in production).
        GrantPool pool = new GrantPool(IERC20(address(usdc)), deployer);
        EpochDistributor dist = new EpochDistributor(pool, deployer, address(timelock), deployer);

        // 5. Wire roles.
        timelock.grantRole(timelock.PROPOSER_ROLE(), address(gov));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0)); // anyone may execute a queued tx
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(gov));
        pool.grantRole(pool.SPENDER_ROLE(), address(dist));

        // 6. Deployer drops its timelock admin so only governance controls execution.
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), deployer);

        // 7. Seed demo funds + voting stake so the loop can be run immediately.
        usdc.mint(address(pool), 100_000e6);
        votes.mint(deployer, 1_000e18);

        vm.stopBroadcast();

        console2.log("MockUSDC:        ", address(usdc));
        console2.log("C4CVotesMock:    ", address(votes));
        console2.log("Timelock:        ", address(timelock));
        console2.log("GrantGovernor:   ", address(gov));
        console2.log("GrantPool:       ", address(pool));
        console2.log("EpochDistributor:", address(dist));
        console2.log("Deployer/curator:", deployer);
    }
}
