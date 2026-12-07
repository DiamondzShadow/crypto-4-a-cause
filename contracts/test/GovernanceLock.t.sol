// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IVotes} from "@openzeppelin/contracts/governance/utils/IVotes.sol";
import {IGovernor} from "@openzeppelin/contracts/governance/IGovernor.sol";
import {TimelockController} from "@openzeppelin/contracts/governance/TimelockController.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {C4CLock} from "../src/C4CLock.sol";
import {GrantPool} from "../src/governance/GrantPool.sol";
import {EpochDistributor} from "../src/governance/EpochDistributor.sol";
import {C4CGrantGovernor} from "../src/governance/C4CGrantGovernor.sol";

contract LockGovC4C is ERC20 {
    constructor() ERC20("Crypto 4 A Cause Fund", "C4C") {}
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract LockGovPass is ERC721 {
    constructor() ERC721("Pass", "P") {}
    function mint(address to, uint256 id) external { _mint(to, id); }
}

/// Grant governance on Arbitrum: plain voting with locked C4C (C4CLock, timestamp clock), as deployed by
/// script/DeployPlainVotingArbitrum.s.sol (1-day delay, 5-day vote, 2-day timelock, no identity check, the treasury
/// can't vote).
contract GovernanceLockTest is Test {
    LockGovC4C c4c;
    LockGovPass pass;
    C4CLock lockC;
    MockERC20 usdc;
    TimelockController timelock;
    C4CGrantGovernor gov;
    GrantPool pool;
    EpochDistributor dist;

    address safe = address(0x5AFE);
    address alice = address(0xA1);
    address bob = address(0xB0);
    address whale = address(0x1);
    address stranger = address(0x5);
    address charityA = address(0xCA);
    address charityB = address(0xCB);

    uint48 constant DELAY = 1 days;
    uint32 constant PERIOD = 5 days;
    uint256 constant TIMELOCK_DELAY = 2 days;
    uint256 constant QUORUM = 1_000_000e18;
    uint256 constant POOL = 100_000e6;

    function setUp() public {
        vm.warp(1_800_000_000);
        c4c = new LockGovC4C();
        pass = new LockGovPass();
        lockC = new C4CLock(IERC20(address(c4c)), IERC721(address(pass)));
        usdc = new MockERC20("USD Coin", "USDC", 6);

        address[] memory none = new address[](0);
        timelock = new TimelockController(TIMELOCK_DELAY, none, none, address(this));
        gov = new C4CGrantGovernor(IVotes(address(lockC)), timelock, DELAY, PERIOD, 0, QUORUM, safe);
        pool = new GrantPool(usdc, address(this));
        dist = new EpochDistributor(pool, safe, address(timelock), safe);
        timelock.grantRole(timelock.PROPOSER_ROLE(), address(gov));
        timelock.grantRole(timelock.EXECUTOR_ROLE(), address(0));
        timelock.grantRole(timelock.CANCELLER_ROLE(), address(gov));
        pool.grantRole(pool.SPENDER_ROLE(), address(dist));

        vm.startPrank(safe);
        dist.setEligible(charityA, true);
        dist.setEligible(charityB, true);
        vm.stopPrank();
        usdc.mint(address(pool), POOL);

        _lock(alice, 1_000_000e18, 365 days);
        _lock(bob, 1_000_000e18, 365 days);
        _lock(whale, 100_000_000e18, 365 days);
        _lock(safe, 1_000_000_000e18, 365 days); // even if the treasury locked C4C, it couldn't vote
        vm.warp(block.timestamp + 1); // seal the lock checkpoints
    }

    function _lock(address who, uint256 amount, uint256 duration) internal {
        c4c.mint(who, amount);
        vm.startPrank(who);
        c4c.approve(address(lockC), amount);
        lockC.lock(amount, duration);
        vm.stopPrank();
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
        c[0] = abi.encodeCall(EpochDistributor.distributeEpoch, (charities, weights));
        d = "Epoch 1: A/B";
    }

    function test_clock_is_timestamp_from_the_lock() public view {
        assertEq(gov.clock(), uint48(block.timestamp));
        assertEq(gov.CLOCK_MODE(), "mode=timestamp");
        assertEq(gov.votingDelay(), 1 days);
        assertEq(gov.votingPeriod(), 5 days);
    }

    function test_full_loop_locked_c4c_pays_grants() public {
        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(6000, 4000);
        vm.prank(alice);
        uint256 pid = gov.propose(t, v, c, d);
        vm.warp(block.timestamp + DELAY + 1);
        assertEq(uint256(gov.state(pid)), uint256(IGovernor.ProposalState.Active));
        vm.prank(alice);
        gov.castVote(pid, 1);
        vm.prank(bob);
        gov.castVote(pid, 1);
        vm.warp(block.timestamp + PERIOD + 1);
        assertEq(uint256(gov.state(pid)), uint256(IGovernor.ProposalState.Succeeded));
        gov.queue(t, v, c, keccak256(bytes(d)));
        vm.warp(block.timestamp + TIMELOCK_DELAY + 1);
        gov.execute(t, v, c, keccak256(bytes(d)));
        assertEq(usdc.balanceOf(charityA), (POOL * 6000) / 10_000);
        assertEq(usdc.balanceOf(charityB), (POOL * 4000) / 10_000);
    }

    function test_one_unit_of_lock_power_is_one_vote() public {
        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(5000, 5000);
        vm.prank(alice);
        uint256 pid = gov.propose(t, v, c, d);
        vm.warp(block.timestamp + DELAY + 1);
        vm.prank(alice);
        gov.castVote(pid, 1);
        vm.prank(whale);
        gov.castVote(pid, 0);
        (uint256 against, uint256 forVotes,) = gov.proposalVotes(pid);
        uint256 snap = gov.proposalSnapshot(pid);
        assertEq(forVotes, lockC.getPastVotes(alice, snap));
        assertEq(against, lockC.getPastVotes(whale, snap));
        assertApproxEqRel(forVotes, 2_000_000e18, 0.001e18); // a 1-year lock doubles power
        vm.warp(block.timestamp + PERIOD + 1);
        assertEq(uint256(gov.state(pid)), uint256(IGovernor.ProposalState.Defeated)); // the bigger holder decides
    }

    function test_anyone_with_locked_c4c_votes_no_identity_check() public {
        _lock(stranger, 2_000_000e18, 365 days);
        vm.warp(block.timestamp + 1);
        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(5000, 5000);
        vm.prank(stranger);
        uint256 pid = gov.propose(t, v, c, d);
        vm.warp(block.timestamp + DELAY + 1);
        vm.prank(stranger);
        gov.castVote(pid, 1);
        (, uint256 forVotes,) = gov.proposalVotes(pid);
        assertGt(forVotes, 0);
    }

    function test_treasury_cannot_vote_or_propose() public {
        assertGt(lockC.getVotes(safe), 0);
        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(5000, 5000);
        vm.expectRevert(C4CGrantGovernor.TreasuryCannotVote.selector);
        vm.prank(safe);
        gov.propose(t, v, c, d);
        vm.prank(alice);
        uint256 pid = gov.propose(t, v, c, d);
        vm.warp(block.timestamp + DELAY + 1);
        vm.expectRevert(C4CGrantGovernor.TreasuryCannotVote.selector);
        vm.prank(safe);
        gov.castVote(pid, 1);
    }

    function test_quorum_is_one_million_lock_power() public {
        address small = address(0x5111);
        _lock(small, 100_000e18, 30 days);
        vm.warp(block.timestamp + 1);
        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(5000, 5000);
        vm.prank(small);
        uint256 pid = gov.propose(t, v, c, d);
        vm.warp(block.timestamp + DELAY + 1);
        vm.prank(small);
        gov.castVote(pid, 1);
        vm.warp(block.timestamp + PERIOD + 1);
        assertEq(uint256(gov.state(pid)), uint256(IGovernor.ProposalState.Defeated)); // under quorum
    }

    function test_unlocked_holder_has_no_votes() public {
        c4c.mint(stranger, 50_000_000e18);
        (address[] memory t, uint256[] memory v, bytes[] memory c, string memory d) = _proposal(5000, 5000);
        vm.prank(alice);
        uint256 pid = gov.propose(t, v, c, d);
        vm.warp(block.timestamp + DELAY + 1);
        assertEq(gov.getVotes(stranger, gov.proposalSnapshot(pid)), 0);
    }

    function test_only_timelock_distributes() public {
        address[] memory charities = new address[](1);
        charities[0] = charityA;
        uint256[] memory weights = new uint256[](1);
        weights[0] = 10_000;
        vm.expectRevert();
        vm.prank(safe);
        dist.distributeEpoch(charities, weights);
    }

    function _sqrt(uint256 x) internal pure returns (uint256 y) {
        if (x == 0) return 0;
        uint256 z = (x + 1) / 2;
        y = x;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
    }
}
