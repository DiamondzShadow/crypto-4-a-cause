// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {GrantPool} from "../src/governance/GrantPool.sol";
import {EpochDistributor} from "../src/governance/EpochDistributor.sol";
import {GrantGovernor, IIdentityRegistry} from "../src/governance/GrantGovernor.sol";

/// @title DeployGovernancePolygon
/// @notice MAINNET (Polygon 137) deploy for the C4C grant-governance stack, wired to the REAL C4C
///         token, REAL USDC, and the deployed ComplianceRegistry (identity gate) — no mocks. Admin
///         and curation go to the production Safe; only governance (via the Timelock) controls
///         execution and distribution.
///
///         🚨 COUNSEL-GATED. Do NOT broadcast without: (1) legal sign-off (securities/Howey,
///         charity solicitation, money-transmission — see docs/GOVERNANCE-DESIGN.md §11), (2) a
///         funded deployer key, (3) reviewed governance params (§14), and (4) the Amoy prototype
///         exercised end-to-end first. This script is deploy-READY, not a licence to deploy.
///
/// Usage (after sign-off):
///   DEPLOYER_KEY=0x... [GOV_* overrides] forge script script/DeployGovernancePolygon.s.sol \
///     --rpc-url $POLYGON_RPC_URL --broadcast --verify
contract DeployGovernancePolygon is Script {
    // Real, deployed Polygon mainnet contracts (see docs/DEPLOYMENTS.md).
    address constant C4C = 0x8Fd0195469b51a935dC3C48617ced6B400E38C9C; // ERC20Votes governance token
    address constant USDC = 0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359; // native USDC (6dec) — pool asset
    address constant COMPLIANCE = 0xD33DBb5811a413e17961DfC1Bc1ec447297983f3; // KYC identity gate
    address constant SAFE = 0xdF46A5083C01C82b2e70fF97E9cf27fC80000851; // custody/admin Safe (default)

    function run() external {
        uint256 pk = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(pk);

        // Governance params — REVIEW before deploy (design §14). Overridable via env.
        // Polygon ~2.1s/block → ~41,142 blocks/day.
        uint48 votingDelay = uint48(vm.envOr("GOV_VOTING_DELAY", uint256(41_142))); // ~1 day
        uint32 votingPeriod = uint32(vm.envOr("GOV_VOTING_PERIOD", uint256(205_714))); // ~5 days
        uint256 proposalThreshold = vm.envOr("GOV_PROPOSAL_THRESHOLD", uint256(0));
        uint256 quorum = vm.envOr("GOV_QUORUM", uint256(1e10)); // sqrt-weighted units — TUNE to verified base
        uint256 voteCap = vm.envOr("GOV_VOTE_CAP", uint256(0)); // 0 = uncapped; set a per-voter cap for prod
        uint256 timelockDelay = vm.envOr("GOV_TIMELOCK_DELAY", uint256(2 days));
        address adminSafe = vm.envOr("GOV_ADMIN_SAFE", SAFE);

        vm.startBroadcast(pk);

        // 1. Pool — deployer is temporary admin so it can grant SPENDER, then hands admin to the Safe.
        GrantPool pool = new GrantPool(IERC20(USDC), deployer);

        // 2. Timelock — deployer temporary admin to wire roles, then renounces.
        address[] memory none = new address[](0);
        TimelockController timelock = new TimelockController(timelockDelay, none, none, deployer);

        // 3. Governor — real C4C votes + ComplianceRegistry identity gate (sybil resistance).
        GrantGovernor gov = new GrantGovernor(
            IVotes(C4C),
            timelock,
            votingDelay,
            votingPeriod,
            proposalThreshold,
            quorum,
            voteCap,
            IIdentityRegistry(COMPLIANCE)
        );

        // 4. Distributor — admin + curator = Safe; executor = Timelock (only a passed vote distributes).
        EpochDistributor dist = new EpochDistributor(pool, adminSafe, address(timelock), adminSafe);

        // 5. Wire roles.
        timelock.grantRole(timelock.PROPOSER_ROLE(), address(gov));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0)); // anyone may execute a queued tx
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(gov));
        pool.grantRole(pool.SPENDER_ROLE(), address(dist));

        // 6. Hand custody to the Safe; deployer drops all its admin power.
        pool.grantRole(pool.DEFAULT_ADMIN_ROLE(), adminSafe);
        pool.renounceRole(pool.DEFAULT_ADMIN_ROLE(), deployer);
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), deployer);

        vm.stopBroadcast();

        console2.log("C4C (votes):     ", C4C);
        console2.log("USDC (pool):     ", USDC);
        console2.log("ComplianceGate:  ", COMPLIANCE);
        console2.log("Admin Safe:      ", adminSafe);
        console2.log("GrantPool:       ", address(pool));
        console2.log("Timelock:        ", address(timelock));
        console2.log("GrantGovernor:   ", address(gov));
        console2.log("EpochDistributor:", address(dist));
        console2.log("--- post-deploy (Safe): fund pool, setEligible(charity) per epoch ---");
    }
}
