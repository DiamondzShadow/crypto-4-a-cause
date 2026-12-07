// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ISanctionsList} from "../src/DonationRouter.sol";
import {CharityClaims, IC4CLockView} from "../src/CharityClaims.sol";

/// Arbitrum One fork: real native USDC, the live C4CLock and the Chainalysis oracle.
///   ARB_RPC=<url> forge test --match-contract CharityClaimsForkTest
contract CharityClaimsForkTest is Test {
    address constant SAFE = 0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363;
    IERC20 constant USDC = IERC20(0xaf88d065e77c8cC2239327C5EDb3A432268e5831);
    address constant LOCK = 0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8;
    address constant SANCTIONS = 0x40C57923924B5c5c5455c48D93317139ADDaC8fb;

    CharityClaims claims;
    address donor = makeAddr("donor");
    uint256 charityKey = 0xC4A;
    address charity;
    address keeper = makeAddr("keeper");

    function setUp() public {
        string memory rpc = vm.envOr("ARB_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        charity = vm.addr(charityKey);
        claims = new CharityClaims(USDC, IC4CLockView(LOCK), SAFE, SAFE, 250, 200, 1_000_000e18, ISanctionsList(SANCTIONS));
        deal(address(USDC), donor, 1_000e6);
    }

    function test_fork_gift_then_gasless_claim() public {
        if (address(claims) == address(0)) return;
        uint256 safeBefore = USDC.balanceOf(SAFE);
        vm.startPrank(donor);
        USDC.approve(address(claims), 100e6);
        uint256 id = claims.donate(charity, 100e6, bytes32("fork"));
        vm.stopPrank();
        assertEq(USDC.balanceOf(address(claims)), 100e6);
        assertFalse(claims.hasDiscount(charity)); // nobody has C4C locked yet: supply is 0

        uint256[] memory ids = new uint256[](1);
        ids[0] = id;
        uint256 deadline = block.timestamp + 1 hours;
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(charityKey, claims.claimDigest(charity, ids, charity, 0, deadline));
        vm.prank(keeper);
        claims.claimWithSig(charity, ids, charity, deadline, abi.encodePacked(r, s, v));
        assertEq(USDC.balanceOf(charity), 97.5e6);
        assertEq(USDC.balanceOf(SAFE) - safeBefore, 2.5e6);
        assertEq(USDC.balanceOf(address(claims)), 0);
    }

    function test_fork_discount_reads_live_lock() public {
        if (address(claims) == address(0)) return;
        // Pretend the charity has 1M C4C locked for 30 days in the live lock: write its lockOf slot.
        // Lock storage: lockOf is the first mapping after ReentrancyGuard's slot (slot 1). Find it by probing.
        bytes32 slot;
        bool found;
        for (uint256 base; base < 10 && !found; ++base) {
            slot = keccak256(abi.encode(charity, base));
            vm.store(LOCK, slot, bytes32((uint256(block.timestamp + 30 days) << 128) | 1_000_000e18));
            (uint128 amount,,) = IC4CLockView(LOCK).lockOf(charity);
            if (amount == 1_000_000e18) found = true;
            else vm.store(LOCK, slot, bytes32(0));
        }
        assertTrue(found, "lockOf slot");
        assertTrue(claims.hasDiscount(charity));
    }
}
