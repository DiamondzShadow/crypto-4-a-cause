// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {GrantPool} from "../src/governance/GrantPool.sol";
import {EpochDistributor} from "../src/governance/EpochDistributor.sol";
import {C4CGrantGovernor} from "../src/governance/C4CGrantGovernor.sol";

interface ISafe {
    function getThreshold() external view returns (uint256);
}

/// @notice Arbitrum One: plain grant voting (owner, 2026-12-06). Locked C4C votes one for one with no identity check,
///         and the treasury Safe can't vote or propose. Replaces the quadratic, identity-gated stack deployed earlier the
///         same day (never funded, never used). The endowment (StrategicReserve) is unchanged.
///   forge script script/DeployPlainVotingArbitrum.s.sol --rpc-url <arbitrum rpc> --broadcast --private-key $PRIVATE_KEY
contract DeployPlainVotingArbitrum is Script {
    address constant SAFE = 0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363;
    address constant USDC = 0xaf88d065e77c8cC2239327C5EDb3A432268e5831;
    address constant LOCK = 0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8;

    uint48 constant VOTING_DELAY = 1 days; // seconds: the lock's clock is a timestamp
    uint32 constant VOTING_PERIOD = 5 days;
    uint256 constant TIMELOCK_DELAY = 2 days;
    uint256 constant QUORUM = 1_000_000e18; // lock power voting for or abstain

    function run() external {
        require(block.chainid == 42161, "Arbitrum One only");
        require(SAFE.code.length > 0 && ISafe(SAFE).getThreshold() > 0, "SAFE is not a Safe");
        require(LOCK.code.length > 0 && USDC.code.length > 0, "missing contract");

        vm.startBroadcast();
        address deployer = msg.sender;
        GrantPool pool = new GrantPool(IERC20(USDC), deployer);
        address[] memory none = new address[](0);
        TimelockController timelock = new TimelockController(TIMELOCK_DELAY, none, none, deployer);
        C4CGrantGovernor gov = new C4CGrantGovernor(IVotes(LOCK), timelock, VOTING_DELAY, VOTING_PERIOD, 0, QUORUM, SAFE);
        EpochDistributor dist = new EpochDistributor(pool, SAFE, address(timelock), SAFE);

        timelock.grantRole(timelock.PROPOSER_ROLE(), address(gov));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0)); // anyone may execute a queued vote
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(gov));
        pool.grantRole(pool.SPENDER_ROLE(), address(dist));
        pool.grantRole(pool.DEFAULT_ADMIN_ROLE(), SAFE);
        pool.renounceRole(pool.DEFAULT_ADMIN_ROLE(), deployer);
        timelock.renounceRole(timelock.DEFAULT_ADMIN_ROLE(), deployer);
        vm.stopBroadcast();

        console2.log("GrantPool         ", address(pool));
        console2.log("Timelock          ", address(timelock));
        console2.log("C4CGrantGovernor  ", address(gov));
        console2.log("EpochDistributor  ", address(dist));
    }
}
