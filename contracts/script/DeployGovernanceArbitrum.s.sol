// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {StrategicReserve} from "../src/StrategicReserve.sol";
import {GrantPool} from "../src/governance/GrantPool.sol";
import {EpochDistributor} from "../src/governance/EpochDistributor.sol";
import {GrantGovernor, IIdentityRegistry} from "../src/governance/GrantGovernor.sol";

interface ISafe {
    function getThreshold() external view returns (uint256);
}

/// @notice Arbitrum One: grant voting and the endowment, moved off Polygon (owner, 2026-12-06).
///   - Votes = C4CLock (locked C4C; timestamp clock). Holding without locking gives no votes.
///   - Voters must be identity-verified in a new ComplianceRegistry (admin = Safe).
///   - GrantPool (USDC) pays charities only through EpochDistributor, only after a vote passes and a 2-day timelock.
///   - StrategicReserve (USDC endowment): pays out only what it holds above its principal. No yield source yet; the
///     Safe adds one (`addSink`) when it picks a vault.
/// Everything is administered by the Arbitrum Safe; the deployer keeps no role.
///   forge script script/DeployGovernanceArbitrum.s.sol --rpc-url <arbitrum rpc> --broadcast --private-key $PRIVATE_KEY
contract DeployGovernanceArbitrum is Script {
    address constant SAFE = 0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363;
    address constant USDC = 0xaf88d065e77c8cC2239327C5EDb3A432268e5831;
    address constant LOCK = 0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8;

    uint48 constant VOTING_DELAY = 1 days; // seconds: the lock's clock is a timestamp
    uint32 constant VOTING_PERIOD = 5 days;
    uint256 constant TIMELOCK_DELAY = 2 days;
    uint256 constant QUORUM = 1e12; // sqrt-weighted: about 1M C4C of lock power in total
    uint256 constant VOTE_CAP = 3162277660168; // per voter: sqrt of 10M C4C of lock power

    function run() external {
        require(block.chainid == 42161, "Arbitrum One only");
        require(SAFE.code.length > 0 && ISafe(SAFE).getThreshold() > 0, "SAFE is not a Safe");
        require(LOCK.code.length > 0 && USDC.code.length > 0, "missing contract");

        vm.startBroadcast();
        address deployer = msg.sender;

        ComplianceRegistry kyc = new ComplianceRegistry(SAFE);
        StrategicReserve reserve = new StrategicReserve(IERC20(USDC), SAFE);

        GrantPool pool = new GrantPool(IERC20(USDC), deployer);
        address[] memory none = new address[](0);
        TimelockController timelock = new TimelockController(TIMELOCK_DELAY, none, none, deployer);
        GrantGovernor gov = new GrantGovernor(
            IVotes(LOCK), timelock, VOTING_DELAY, VOTING_PERIOD, 0, QUORUM, VOTE_CAP, IIdentityRegistry(address(kyc))
        );
        EpochDistributor dist = new EpochDistributor(pool, SAFE, address(timelock), SAFE);

        timelock.grantRole(timelock.PROPOSER_ROLE(), address(gov));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0)); // anyone may execute a queued vote
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(gov));
        pool.grantRole(pool.SPENDER_ROLE(), address(dist));
        pool.grantRole(pool.DEFAULT_ADMIN_ROLE(), SAFE);
        pool.renounceRole(pool.DEFAULT_ADMIN_ROLE(), deployer);
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), deployer);
        vm.stopBroadcast();

        console2.log("ComplianceRegistry", address(kyc));
        console2.log("StrategicReserve  ", address(reserve));
        console2.log("GrantPool         ", address(pool));
        console2.log("Timelock          ", address(timelock));
        console2.log("GrantGovernor     ", address(gov));
        console2.log("EpochDistributor  ", address(dist));
    }
}
