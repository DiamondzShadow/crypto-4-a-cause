// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {C4CVotesMock} from "../src/governance/C4CVotesMock.sol";
import {GrantPool} from "../src/governance/GrantPool.sol";
import {EpochDistributor} from "../src/governance/EpochDistributor.sol";
import {GrantGovernor, IIdentityRegistry} from "../src/governance/GrantGovernor.sol";
import {GovernorCountingQuadratic} from "../src/governance/GovernorCountingQuadratic.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";

contract GovernanceTest is Test {
    MockERC20 usdc;
    C4CVotesMock votes;
    TimelockController timelock;
    GrantGovernor gov;
    GrantPool pool;
    EpochDistributor dist;

    address admin = address(0xA11CE);
    address curator = address(0xC0FFEE);
    address alice = address(0x2);
    address bob = address(0x3);
    address whale = address(0x1);
    address charityA = address(0xCA);
    address charityB = address(0xCB);

    uint48 constant VOTING_DELAY = 1;
    uint32 constant VOTING_PERIOD = 50; // blocks (test)
    uint256 constant TIMELOCK_DELAY = 1 days;
    uint256 constant POOL = 100_000e6; // 100k test USDC

    function setUp() public {
        usdc = new MockERC20("USD Coin", "USDC", 6);
        votes = new C4CVotesMock();

        address[] memory none = new address[](0);
        timelock = new TimelockController(TIMELOCK_DELAY, none, none, admin);

        // quorum = 1e9 sqrt-units, no per-voter cap, no identity gate (testnet default)
        gov = new GrantGovernor(votes, timelock, VOTING_DELAY, VOTING_PERIOD, 0, 1e9, 0, IIdentityRegistry(address(0)));
        pool = new GrantPool(usdc, admin);
        dist = new EpochDistributor(pool, admin, address(timelock), curator);

        vm.startPrank(admin);
        timelock.grantRole(timelock.PROPOSER_ROLE(), address(gov));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0)); // anyone can execute a queued tx
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(gov));
        pool.grantRole(pool.SPENDER_ROLE(), address(dist));
        vm.stopPrank();

        vm.startPrank(curator);
        dist.setEligible(charityA, true);
        dist.setEligible(charityB, true);
        vm.stopPrank();

        usdc.mint(address(pool), POOL);

        votes.mint(alice, 100e18);
        votes.mint(bob, 100e18);
        votes.mint(whale, 10_000e18); // 100x alice's stake
        vm.prank(alice);
        votes.delegate(alice);
        vm.prank(bob);
        votes.delegate(bob);
        vm.prank(whale);
        votes.delegate(whale);
        vm.roll(block.number + 1); // seal the delegation checkpoint
    }

    function _proposal(uint256 wA, uint256 wB)
        internal
        view
        returns (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d)
    {
        address[] memory charities = new address[](2);
        charities[0] = charityA;
        charities[1] = charityB;
        uint256[] memory weights = new uint256[](2);
        weights[0] = wA;
        weights[1] = wB;
        t = new address[](1);
        v = new uint256[](1);
        c = new bytes[](1);
        t[0] = address(dist);
        v[0] = 0;
        c[0] = abi.encodeCall(EpochDistributor.distributeEpoch, (charities, weights));
        d = "Epoch: A/B allocation";
    }

    function _runToSucceeded(uint256 wA, uint256 wB)
        internal
        returns (address[] memory t, uint256[] memory v, bytes[] memory c, bytes32 dh)
    {
        string memory d;
        (t, v, c, d) = _proposal(wA, wB);
        vm.prank(alice);
        uint256 pid = gov.propose(t, v, c, d);
        vm.roll(block.number + VOTING_DELAY + 1);
        assertEq(uint256(gov.state(pid)), uint256(IGovernor.ProposalState.Active));
        vm.prank(alice);
        gov.castVote(pid, 1);
        vm.prank(bob);
        gov.castVote(pid, 1);
        vm.prank(whale);
        gov.castVote(pid, 1);
        vm.roll(block.number + VOTING_PERIOD + 1);
        assertEq(uint256(gov.state(pid)), uint256(IGovernor.ProposalState.Succeeded));
        dh = keccak256(bytes(d));
    }

    /// End-to-end: propose → vote → queue → timelock → execute → charities paid by weight.
    function test_fullGovernanceLoop() public {
        (address[] memory t, uint256[] memory v, bytes[] memory c, bytes32 dh) = _runToSucceeded(6000, 4000);
        gov.queue(t, v, c, dh);
        vm.warp(block.timestamp + TIMELOCK_DELAY + 1);
        gov.execute(t, v, c, dh);

        assertEq(usdc.balanceOf(charityA), (POOL * 6000) / 10_000);
        assertEq(usdc.balanceOf(charityB), (POOL * 4000) / 10_000);
        assertEq(dist.currentEpoch(), 1);
    }

    /// Quadratic curve: whale's 100× stake yields only 10× the vote weight.
    function test_quadratic_dampens_whale() public {
        (,,, string memory d) = _proposal(5000, 5000);
        (address[] memory t, uint256[] memory v, bytes[] memory c,) = _proposal(5000, 5000);
        vm.prank(alice);
        uint256 pid = gov.propose(t, v, c, d);
        vm.roll(block.number + VOTING_DELAY + 1);
        vm.prank(alice);
        gov.castVote(pid, 1);
        vm.prank(whale);
        gov.castVote(pid, 1);

        (, uint256 forVotes,) = gov.proposalVotes(pid);
        // sqrt(100e18)=1e10 (alice), sqrt(10000e18)=1e11 (whale) → whale is 10× alice, not 100×.
        assertEq(forVotes, 1e10 + 1e11);
    }

    /// Weights that don't sum to 100% are rejected at execution.
    function test_reverts_weightsNot100() public {
        (address[] memory t, uint256[] memory v, bytes[] memory c, bytes32 dh) = _runToSucceeded(6000, 3000);
        gov.queue(t, v, c, dh);
        vm.warp(block.timestamp + TIMELOCK_DELAY + 1);
        vm.expectRevert(); // TimelockController wraps the EpochDistributor revert
        gov.execute(t, v, c, dh);
    }

    /// An un-eligible recipient can't receive a grant even if voted.
    function test_reverts_ineligibleCharity() public {
        vm.prank(curator);
        dist.setEligible(charityB, false);
        (address[] memory t, uint256[] memory v, bytes[] memory c, bytes32 dh) = _runToSucceeded(6000, 4000);
        gov.queue(t, v, c, dh);
        vm.warp(block.timestamp + TIMELOCK_DELAY + 1);
        vm.expectRevert();
        gov.execute(t, v, c, dh);
    }

    /// Only the governance executor (Timelock) can distribute — no direct calls.
    function test_reverts_directDistribute() public {
        address[] memory charities = new address[](1);
        charities[0] = charityA;
        uint256[] memory weights = new uint256[](1);
        weights[0] = 10_000;
        vm.expectRevert(
            abi.encodeWithSelector(
                IAccessControl.AccessControlUnauthorizedAccount.selector, address(this), dist.EXECUTOR_ROLE()
            )
        );
        dist.distributeEpoch(charities, weights);
    }

    /// Per-voter cap clamps the post-sqrt weight.
    function test_voteCap() public {
        // This test only proposes + votes (never queues), so no timelock PROPOSER_ROLE needed.
        GrantGovernor capped =
            new GrantGovernor(votes, timelock, VOTING_DELAY, VOTING_PERIOD, 0, 1, 5e10, IIdentityRegistry(address(0)));
        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(5000, 5000);
        vm.prank(alice);
        uint256 pid = capped.propose(t, v, c, d);
        vm.roll(block.number + VOTING_DELAY + 1);
        vm.prank(whale);
        capped.castVote(pid, 1); // sqrt(10000e18)=1e11, capped to 5e10
        (, uint256 forVotes,) = capped.proposalVotes(pid);
        assertEq(forVotes, 5e10);
    }

    /// Sybil/identity gate: only KYC-verified (canHold) addresses may vote.
    function test_identityGate() public {
        MockCompliance kyc = new MockCompliance();
        GrantGovernor gated =
            new GrantGovernor(votes, timelock, VOTING_DELAY, VOTING_PERIOD, 0, 1, 0, IIdentityRegistry(address(kyc)));

        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(5000, 5000);
        vm.prank(alice);
        uint256 pid = gated.propose(t, v, c, d);
        vm.roll(block.number + VOTING_DELAY + 1);

        // Unverified voter is rejected.
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(GrantGovernor.NotIdentityVerified.selector, alice));
        gated.castVote(pid, 1);

        // Verify alice → she can now vote.
        kyc.set(alice, true);
        vm.prank(alice);
        gated.castVote(pid, 1);
        (, uint256 forVotes,) = gated.proposalVotes(pid);
        assertEq(forVotes, 1e10); // sqrt(100e18)
    }
}

/// @dev Minimal ComplianceRegistry stand-in exposing canHold for the identity-gate test.
contract MockCompliance {
    mapping(address => bool) public verified;

    function canHold(address a) external view returns (bool) {
        return verified[a];
    }

    function set(address a, bool ok) external {
        verified[a] = ok;
    }
}
