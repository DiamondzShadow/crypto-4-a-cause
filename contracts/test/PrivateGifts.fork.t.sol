// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {CharityClaims} from "../src/CharityClaims.sol";
import {PrivateGifts} from "../src/PrivateGifts.sol";
import {ISanctionsList} from "../src/DonationRouter.sol";

/// Fork test against the live CharityClaims on Arbitrum One, pinned to a block. A stand-in for AnomaPay's shared
/// forwarder pays the gift.
contract PrivateGiftsForkTest is Test {
    CharityClaims constant CLAIMS = CharityClaims(0x1AC1890FBe14C3d923f77BFc58824Fa1593f0E1e);
    IERC20 constant USDC = IERC20(0xaf88d065e77c8cC2239327C5EDb3A432268e5831);
    uint256 constant FORK_BLOCK = 535_548_900;
    PrivateGifts gifts;
    address forwarder = makeAddr("anomapay-forwarder");
    address anotherUser = makeAddr("another-anomapay-user");
    address fallbackCharity = makeAddr("fallback-charity");
    address charity = makeAddr("charity");
    uint256 fee;

    event Donated(
        uint256 indexed id, address indexed donor, address indexed charity, bytes32 ref, uint256 amount, uint256 feeBps
    );

    function setUp() public {
        vm.createSelectFork(vm.envOr("ARB_FORK_RPC", string("https://arb1.arbitrum.io/rpc")), FORK_BLOCK);
        gifts = new PrivateGifts(CLAIMS, fallbackCharity);
        fee = CLAIMS.feeBps();
        deal(address(USDC), forwarder, 100e6);
    }

    function _give(uint256 amount, bytes32 receipt) internal returns (uint256 id) {
        vm.startPrank(forwarder);
        USDC.approve(address(gifts), amount); // exactly the gift, in the same batch
        id = gifts.give(charity, amount, receipt);
        vm.stopPrank();
    }

    function _ids(uint256 id) internal pure returns (uint256[] memory ids) {
        ids = new uint256[](1);
        ids[0] = id;
    }

    function _net(uint256 amount) internal view returns (uint256) {
        return amount - amount * fee / 10_000;
    }

    function test_privateGiftLandsUnderTheCharityWithTheReceiptAndNoDonorWallet() public {
        bytes32 receipt = keccak256(abi.encode(keccak256("random-secret"), charity, uint256(5e6), "Jordan, Dec 2026"));
        assertEq(gifts.receiptFor(keccak256("random-secret"), charity, 5e6, "Jordan, Dec 2026"), receipt);
        uint256 next = CLAIMS.giftCount() + 1;
        vm.startPrank(forwarder);
        USDC.approve(address(gifts), 5e6);
        vm.expectEmit(true, true, true, true, address(CLAIMS));
        emit Donated(next, address(gifts), charity, receipt, 5e6, fee); // the charity checks `ref`
        uint256 id = gifts.give(charity, 5e6, receipt);
        vm.stopPrank();
        (address donor,,,, address to, uint96 amount) = CLAIMS.gifts(id);
        assertEq(donor, address(gifts)); // the adapter, never the person or the forwarder
        assertEq(to, charity);
        assertEq(amount, 5e6);
        assertEq(USDC.balanceOf(address(gifts)), 0); // nothing left behind
        assertEq(USDC.allowance(address(gifts), address(CLAIMS)), 0);
    }

    function test_charityClaimsAPrivateGiftAsUsual() public {
        uint256 id = _give(5e6, bytes32("r"));
        uint256 had = USDC.balanceOf(charity);
        vm.prank(charity);
        CLAIMS.claim(_ids(id), charity);
        assertEq(USDC.balanceOf(charity) - had, _net(5e6));
    }

    function test_noDonorCanReclaimAPrivateGift() public {
        uint256 id = _give(5e6, bytes32("r"));
        vm.warp(block.timestamp + 366 days);
        vm.prank(forwarder);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotYourGift.selector, id));
        CLAIMS.reclaim(_ids(id));
        vm.prank(anotherUser);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotYourGift.selector, id));
        CLAIMS.reclaim(_ids(id));
        vm.prank(charity); // the charity can still claim it
        CLAIMS.claim(_ids(id), charity);
    }

    function test_anUnclaimedGiftGoesOnToTheFallbackCharityAfterAYear() public {
        uint256 id = _give(5e6, bytes32("r"));
        vm.warp(block.timestamp + 366 days); // past RECLAIM_AFTER, still in the adapter's grace month
        vm.expectRevert(abi.encodeWithSelector(PrivateGifts.InGrace.selector, id, block.timestamp - 366 days + 395 days));
        gifts.recoverExpired(_ids(id));
        vm.warp(block.timestamp + 30 days);
        vm.prank(anotherUser); // anyone may trigger it; the money can only go to the fallback charity
        uint256 next = gifts.recoverExpired(_ids(id));
        (,,,, address to, uint96 amount) = CLAIMS.gifts(next);
        assertEq(to, fallbackCharity);
        assertEq(amount, 5e6);
        assertEq(USDC.balanceOf(anotherUser), 0);
        assertEq(USDC.balanceOf(address(gifts)), 0);
        vm.prank(charity); // the old gift is gone
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotWaiting.selector, id));
        CLAIMS.claim(_ids(id), charity);
    }

    function test_theFallbackCantBeTheTreasuryOrAContract() public {
        address treasury = CLAIMS.treasury();
        vm.expectRevert(PrivateGifts.BadFallback.selector);
        new PrivateGifts(CLAIMS, treasury);
        vm.expectRevert(PrivateGifts.BadFallback.selector);
        new PrivateGifts(CLAIMS, address(CLAIMS));
        vm.expectRevert(PrivateGifts.BadFallback.selector);
        new PrivateGifts(CLAIMS, address(0));
    }

    function test_strayUsdcIsPassedToTheFallbackCharity() public {
        vm.expectRevert(PrivateGifts.NothingToSweep.selector);
        gifts.sweep();
        vm.prank(forwarder);
        USDC.transfer(address(gifts), 3e6); // sent by mistake
        vm.prank(anotherUser);
        uint256 id = gifts.sweep();
        (,,,, address to, uint96 amount) = CLAIMS.gifts(id);
        assertEq(to, fallbackCharity);
        assertEq(amount, 3e6);
    }

    function test_onlyTheCallerPays_notWhoeverApprovedTheAdapter() public {
        vm.prank(forwarder);
        USDC.approve(address(gifts), 5e6); // left approved
        vm.prank(anotherUser);
        vm.expectRevert(); // USDC's own transfer error: anotherUser has no balance
        gifts.give(charity, 5e6, bytes32("r"));
        assertEq(USDC.balanceOf(forwarder), 100e6);
    }

    function test_aSanctionedCallerIsRefused() public {
        ISanctionsList list = CLAIMS.sanctions();
        assertTrue(address(list) != address(0));
        vm.mockCall(address(list), abi.encodeCall(ISanctionsList.isSanctioned, (forwarder)), abi.encode(true));
        vm.startPrank(forwarder);
        USDC.approve(address(gifts), 5e6);
        vm.expectRevert(abi.encodeWithSelector(PrivateGifts.Sanctioned.selector, forwarder));
        gifts.give(charity, 5e6, bytes32("r"));
        vm.stopPrank();
    }

    function test_aPausedCharityClaimsRefusesTheWholeGift() public {
        bytes32 pauser = CLAIMS.DEFAULT_ADMIN_ROLE();
        address admin = makeAddr("admin");
        vm.store(address(CLAIMS), keccak256(abi.encode(admin, keccak256(abi.encode(pauser, uint256(0))))), bytes32(uint256(1)));
        assertTrue(CLAIMS.hasRole(pauser, admin)); // AccessControl roles sit at slot 0
        vm.prank(admin);
        CLAIMS.pause();
        vm.startPrank(forwarder);
        USDC.approve(address(gifts), 5e6);
        vm.expectRevert();
        gifts.give(charity, 5e6, bytes32("r"));
        vm.stopPrank();
        assertEq(USDC.balanceOf(forwarder), 100e6); // nothing moved
    }
}
