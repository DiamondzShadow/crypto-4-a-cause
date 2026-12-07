// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC721Receiver} from "@openzeppelin/contracts/token/ERC721/IERC721Receiver.sol";
import {C4CLock} from "../src/C4CLock.sol";
import {C4CFounderPass} from "../src/C4CFounderPass.sol";

contract MockC4C is ERC20 {
    constructor() ERC20("Crypto 4 A Cause Fund", "C4C") {}
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract C4CLockTest is Test {
    MockC4C c4c;
    C4CFounderPass pass;
    C4CLock locker;
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address safe = makeAddr("safe");

    function setUp() public {
        vm.warp(1_800_000_000);
        c4c = new MockC4C();
        address[] memory to = new address[](2);
        uint8[] memory tiers = new uint8[](2);
        (to[0], to[1]) = (alice, safe);
        pass = new C4CFounderPass(safe, "", to, tiers);
        locker = new C4CLock(c4c, pass);
        for (uint256 i; i < 2; ++i) {
            address who = i == 0 ? alice : bob;
            c4c.mint(who, 1_000e18);
            vm.prank(who);
            c4c.approve(address(locker), type(uint256).max);
        }
    }

    function test_one_year_lock_counts_double() public {
        vm.prank(alice);
        locker.lock(100e18, 365 days);
        assertEq(locker.getVotes(alice), 200e18);
        assertEq(c4c.balanceOf(address(locker)), 100e18);
    }

    function test_shorter_lock_counts_less() public {
        vm.prank(bob);
        locker.lock(365e18, 73 days); // a fifth of a year: 1.2x
        assertEq(locker.getVotes(bob), 438e18);
    }

    function test_duration_limits() public {
        vm.startPrank(alice);
        vm.expectRevert(C4CLock.BadDuration.selector);
        locker.lock(1e18, 29 days);
        vm.expectRevert(C4CLock.BadDuration.selector);
        locker.lock(1e18, 366 days);
        vm.expectRevert(C4CLock.ZeroAmount.selector);
        locker.lock(0, 30 days);
        vm.stopPrank();
    }

    function test_founder_pass_adds_a_quarter_and_comes_back() public {
        vm.startPrank(alice);
        locker.lock(100e18, 365 days);
        pass.approve(address(locker), 1);
        locker.depositPass(1);
        vm.stopPrank();
        assertEq(locker.getVotes(alice), 250e18);
        assertEq(pass.ownerOf(1), address(locker));
        vm.warp(block.timestamp + 365 days);
        vm.prank(alice);
        locker.withdraw();
        assertEq(pass.ownerOf(1), alice);
        assertEq(c4c.balanceOf(alice), 1_000e18);
    }

    function test_passes_cant_be_sent_in_directly() public {
        vm.prank(alice);
        vm.expectRevert(C4CLock.NotAccepted.selector);
        pass.safeTransferFrom(alice, address(locker), 1);
    }

    function test_cant_withdraw_early_and_power_ends_with_the_lock() public {
        vm.prank(alice);
        locker.lock(100e18, 60 days);
        vm.prank(alice);
        vm.expectRevert(C4CLock.LockActive.selector);
        locker.withdraw();
        vm.warp(block.timestamp + 60 days);
        assertEq(locker.getVotes(alice), 0);
        vm.prank(alice);
        vm.expectRevert(C4CLock.LockEnded.selector);
        locker.lock(1e18, 30 days);
        vm.prank(alice);
        locker.withdraw();
        assertEq(c4c.balanceOf(alice), 1_000e18);
    }

    function test_adding_and_extending() public {
        vm.startPrank(alice);
        locker.lock(100e18, 30 days);
        locker.lock(100e18, 30 days); // same end, more tokens
        (uint128 amount, uint48 end,) = locker.lockOf(alice);
        assertEq(amount, 200e18);
        assertEq(end, block.timestamp + 30 days);
        vm.expectRevert(C4CLock.BadDuration.selector);
        locker.extend(30 days);
        locker.extend(365 days);
        vm.stopPrank();
        assertEq(locker.getVotes(alice), 400e18);
    }

    function test_history_for_governance() public {
        uint256 t0 = block.timestamp;
        vm.prank(alice);
        locker.lock(100e18, 365 days);
        vm.warp(t0 + 10);
        vm.prank(bob);
        locker.lock(100e18, 365 days);
        vm.warp(t0 + 20);
        assertEq(locker.getPastVotes(alice, t0), 200e18);
        assertEq(locker.getPastVotes(bob, t0), 0);
        assertEq(locker.getPastTotalSupply(t0), 200e18);
        assertEq(locker.getPastTotalSupply(t0 + 10), 400e18);
        vm.expectRevert(C4CLock.FutureLookup.selector);
        locker.getPastVotes(alice, block.timestamp);
        // After the lock ends its past power still reads correctly for votes taken while it ran.
        vm.warp(t0 + 400 days);
        assertEq(locker.getPastVotes(alice, t0 + 5), 200e18);
        assertEq(locker.getPastVotes(alice, t0 + 366 days), 0);
        assertEq(locker.CLOCK_MODE(), "mode=timestamp");
        assertEq(locker.delegates(bob), bob);
    }

    function test_withdraw_removes_power_from_the_total() public {
        vm.prank(alice);
        locker.lock(100e18, 30 days);
        vm.warp(block.timestamp + 30 days);
        vm.prank(alice);
        locker.withdraw();
        vm.warp(block.timestamp + 1);
        assertEq(locker.getPastTotalSupply(block.timestamp - 1), 0);
    }

    function testFuzz_everyone_gets_exactly_their_tokens_back(uint96 a, uint96 b, uint32 da, uint32 db) public {
        a = uint96(bound(a, 1, 1_000e18));
        b = uint96(bound(b, 1, 1_000e18));
        da = uint32(bound(da, 30 days, 365 days));
        db = uint32(bound(db, 30 days, 365 days));
        vm.prank(alice);
        locker.lock(a, da);
        vm.prank(bob);
        locker.lock(b, db);
        vm.warp(block.timestamp + 365 days);
        vm.prank(alice);
        locker.withdraw();
        vm.prank(bob);
        locker.withdraw();
        assertEq(c4c.balanceOf(alice), 1_000e18);
        assertEq(c4c.balanceOf(bob), 1_000e18);
        assertEq(c4c.balanceOf(address(locker)), 0);
    }

    function test_selector_matches_the_standard() public pure {
        assertEq(IERC721Receiver.onERC721Received.selector, bytes4(0x150b7a02));
    }
}
