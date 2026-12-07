// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {CauseRoyaltyShare} from "../src/CauseRoyaltyShare.sol";
import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {ReserveCauseSink, IStrategicReserveLike} from "../src/adapters/ReserveCauseSink.sol";
import {StrategicReserve} from "../src/StrategicReserve.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

contract CauseRoyaltyShareTest is Test {
    MockERC20 usdc;
    ComplianceRegistry compliance;
    CauseRoyaltyShare share;
    StrategicReserve reserve;
    ReserveCauseSink sink;

    address admin = makeAddr("admin");
    address keeper = makeAddr("keeper");
    address backerA = makeAddr("backerA");
    address backerB = makeAddr("backerB");
    address outsider = makeAddr("outsider");

    uint256 constant UNIT = 1e6; // 6-dec, shares + USDC
    uint256 constant BACKER_BPS = 1000; // 10%

    function setUp() public {
        usdc = new MockERC20("USD Coin", "USDC", 6);
        compliance = new ComplianceRegistry(admin);

        reserve = new StrategicReserve(IERC20(address(usdc)), admin);
        sink = new ReserveCauseSink(IStrategicReserveLike(address(reserve)));

        share = new CauseRoyaltyShare(
            "Cause X Backer Share",
            "cbX",
            IERC20(address(usdc)),
            compliance,
            admin,
            address(sink),
            BACKER_BPS,
            1_000_000 * UNIT // high cap; individual tests tighten it
        );

        vm.startPrank(admin);
        compliance.grantRole(compliance.COMPLIANCE_ROLE(), admin);
        compliance.setStatus(backerA, compliance.KYC());
        compliance.setStatus(backerB, compliance.KYC());
        share.grantRole(share.MINTER_ROLE(), keeper);
        share.grantRole(share.FUNDER_ROLE(), keeper);
        share.grantRole(share.CONFIG_ROLE(), keeper);
        share.grantRole(share.MESSENGER_ROLE(), keeper);
        vm.stopPrank();

        // carve the backer allocation: A 600, B 400 (total 1000 shares)
        vm.startPrank(keeper);
        share.mint(backerA, 600 * UNIT);
        share.mint(backerB, 400 * UNIT);
        vm.stopPrank();
    }

    function _fund(uint256 amount) internal {
        usdc.mint(keeper, amount);
        vm.startPrank(keeper);
        usdc.approve(address(share), amount);
        share.fund(amount);
        vm.stopPrank();
    }

    function test_Fund_splitsBackerAndCause() public {
        _fund(1000 * UNIT);

        // 10% to backers (100), 90% to cause (900)
        assertEq(share.recoupPaid(), 100 * UNIT);
        assertEq(share.totalCauseRouted(), 900 * UNIT);
        assertEq(usdc.balanceOf(address(sink)), 900 * UNIT);
        // pro-rata: A holds 60%, B holds 40% (±1 wei: accumulator rounds down, dust stays claimable)
        assertApproxEqAbs(share.withdrawableDividendOf(backerA), 60 * UNIT, 1);
        assertApproxEqAbs(share.withdrawableDividendOf(backerB), 40 * UNIT, 1);
    }

    function test_Recoup_capsBackerThenAllToCause() public {
        vm.prank(keeper);
        share.setRecoupCap(150 * UNIT);

        _fund(1000 * UNIT); // backer 100 (remaining 150 -> 50 left), cause 900
        assertEq(share.recoupPaid(), 100 * UNIT);

        _fund(1000 * UNIT); // backer capped at 50, cause 950
        assertEq(share.recoupPaid(), 150 * UNIT);
        assertEq(share.recoupRemaining(), 0);

        _fund(1000 * UNIT); // fully recouped -> 100% to cause
        assertEq(share.recoupPaid(), 150 * UNIT);
        assertEq(share.totalCauseRouted(), (900 + 950 + 1000) * UNIT);
        assertEq(usdc.balanceOf(address(sink)), (900 + 950 + 1000) * UNIT);
    }

    function test_Claim_followsHolder() public {
        _fund(1000 * UNIT); // A=60, B=40
        assertApproxEqAbs(share.withdrawableDividendOf(backerA), 60 * UNIT, 1);

        // A sells its entire position to B (both KYC'd) before the next funding
        vm.prank(backerA);
        share.transfer(backerB, 600 * UNIT);

        _fund(1000 * UNIT); // B now holds 100% -> gets the whole 100 backer cut
        // A keeps what accrued while it held; earns nothing from the post-sale funding
        assertApproxEqAbs(share.withdrawableDividendOf(backerA), 60 * UNIT, 1);
        assertApproxEqAbs(share.withdrawableDividendOf(backerB), 140 * UNIT, 2);

        vm.prank(backerA);
        share.claim();
        vm.prank(backerB);
        share.claim();
        assertApproxEqAbs(usdc.balanceOf(backerA), 60 * UNIT, 1);
        assertApproxEqAbs(usdc.balanceOf(backerB), 140 * UNIT, 2);
        assertLe(share.outstandingDividends(), 3); // only sub-wei accumulator dust remains
    }

    function test_Fund_zeroSupplyAllToCause() public {
        CauseRoyaltyShare empty = new CauseRoyaltyShare(
            "Empty", "e", IERC20(address(usdc)), compliance, admin, address(sink), BACKER_BPS, 1_000 * UNIT
        );
        vm.startPrank(admin);
        empty.grantRole(empty.FUNDER_ROLE(), keeper);
        vm.stopPrank();

        usdc.mint(keeper, 1000 * UNIT);
        vm.startPrank(keeper);
        usdc.approve(address(empty), 1000 * UNIT);
        empty.fund(1000 * UNIT);
        vm.stopPrank();

        assertEq(empty.recoupPaid(), 0);
        assertEq(empty.totalCauseRouted(), 1000 * UNIT);
    }

    function test_Transfer_gatedByCompliance() public {
        uint8 expected = compliance.TO_NOT_ALLOWED();
        vm.prank(backerA);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.TransferRestricted.selector, expected));
        share.transfer(outsider, 1 * UNIT);
    }

    function test_Transfer_blockedWhenFrozen() public {
        uint256 kycFrozen = compliance.KYC() | compliance.FROZEN();
        vm.prank(admin);
        compliance.setStatus(backerB, kycFrozen);

        uint8 expected = compliance.TO_FROZEN();
        vm.prank(backerA);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.TransferRestricted.selector, expected));
        share.transfer(backerB, 1 * UNIT);
    }

    function test_Mint_requiresCompliance() public {
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.NotCompliant.selector, outsider));
        share.mint(outsider, 1 * UNIT);
    }

    function test_Mint_minterOnly() public {
        vm.expectRevert();
        share.mint(backerA, 1 * UNIT);
    }

    function test_Claim_blockedWhenFrozen() public {
        _fund(1000 * UNIT); // backerA accrues ~60
        uint256 kycFrozen = compliance.KYC() | compliance.FROZEN();
        vm.prank(admin);
        compliance.setStatus(backerA, kycFrozen);

        vm.prank(backerA);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.NotCompliant.selector, backerA));
        share.claim();
    }

    function test_USPerson_restrictedDuringRegSPhase() public {
        address usPerson = makeAddr("usPerson");
        uint256 kycUs = compliance.KYC() | compliance.US_PERSON();
        vm.startPrank(admin);
        compliance.setStatus(usPerson, kycUs);
        compliance.setRestrictUSPersons(true);
        vm.stopPrank();

        // canHold() is false -> mint blocked
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.NotCompliant.selector, usPerson));
        share.mint(usPerson, 1 * UNIT);

        // transfer to a restricted US person is blocked with the dedicated code
        uint8 expected = compliance.TO_US_PERSON_RESTRICTED();
        vm.prank(backerA);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.TransferRestricted.selector, expected));
        share.transfer(usPerson, 1 * UNIT);

        // lifting the Reg-S restriction lets a KYC'd US person hold again
        vm.prank(admin);
        compliance.setRestrictUSPersons(false);
        vm.prank(keeper);
        share.mint(usPerson, 1 * UNIT);
        assertEq(share.balanceOf(usPerson), 1 * UNIT);
    }

    // --- Phase B bridge custody leg ---

    function test_MintMirror_idempotentAndCompliance() public {
        bytes32 ref = keccak256("cause-x/rt");
        vm.prank(keeper);
        share.mintMirror(ref, backerA, 100 * UNIT);
        assertEq(share.balanceOf(backerA), 700 * UNIT); // 600 from setUp + 100 mirrored
        assertTrue(share.mirrorMinted(ref));

        // same ref cannot mint twice (bridge idempotency)
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.RefAlreadyMinted.selector, ref));
        share.mintMirror(ref, backerA, 100 * UNIT);

        // non-compliant recipient rejected
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.NotCompliant.selector, outsider));
        share.mintMirror(keccak256("cause-x/rt2"), outsider, 1 * UNIT);
    }

    function test_BurnAndRelease_blockedWhenFrozen() public {
        uint256 kycFrozen = compliance.KYC() | compliance.FROZEN();
        vm.prank(admin);
        compliance.setStatus(backerA, kycFrozen);

        vm.prank(backerA);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.NotCompliant.selector, backerA));
        share.burnAndRelease(1 * UNIT, address(0x5701));
    }

    function test_MintMirror_messengerOnly() public {
        vm.expectRevert();
        share.mintMirror(keccak256("r"), backerA, 1 * UNIT);
    }

    function test_BurnAndRelease_burnsAndSignals() public {
        uint256 before = share.balanceOf(backerA);
        vm.prank(backerA);
        vm.expectEmit(true, true, false, true, address(share));
        emit CauseRoyaltyShare.BurnAndRelease(backerA, address(0x5701), 250 * UNIT);
        share.burnAndRelease(250 * UNIT, address(0x5701));
        assertEq(share.balanceOf(backerA), before - 250 * UNIT);
    }

    function test_Rescue_cannotTouchOutstandingDividends() public {
        _fund(1000 * UNIT); // 100 backer USDC stays here as owed; 900 left to the sink
        assertEq(share.outstandingDividends(), 100 * UNIT);

        // nothing is free: balance (100) == owed (100)
        vm.prank(admin);
        vm.expectRevert(abi.encodeWithSelector(CauseRoyaltyShare.RescueExceedsFree.selector, 1, 0));
        share.rescue(IERC20(address(usdc)), admin, 1);

        // a stray donation above the obligation IS rescuable
        usdc.mint(address(share), 25 * UNIT);
        vm.prank(admin);
        share.rescue(IERC20(address(usdc)), admin, 25 * UNIT);
        assertEq(usdc.balanceOf(admin), 25 * UNIT);
        assertEq(share.outstandingDividends(), 100 * UNIT); // obligation intact
    }

    function test_EndowmentIntegration_sweepGrowsPrincipal() public {
        _fund(1000 * UNIT); // 900 cause -> sink
        assertEq(usdc.balanceOf(address(sink)), 900 * UNIT);

        sink.sweep(); // permissionless: push into the endowment corpus
        assertEq(reserve.principal(), 900 * UNIT);
        assertEq(reserve.totalAssets(), 900 * UNIT);
        assertEq(usdc.balanceOf(address(sink)), 0);
    }

    function testFuzz_SplitConservesValue(uint96 amount, uint16 bps, uint96 cap) public {
        amount = uint96(bound(amount, 1, 1e15));
        bps = uint16(bound(bps, 0, 10_000));
        vm.startPrank(keeper);
        share.setBackerBps(bps);
        share.setRecoupCap(cap);
        vm.stopPrank();

        _fund(amount);

        // Every funded wei lands either with backers (held here, owed) or the cause (at the sink).
        assertEq(usdc.balanceOf(address(share)) + usdc.balanceOf(address(sink)), amount);
        assertEq(share.outstandingDividends() + share.totalCauseRouted(), amount);
        // Backers can never extract more than the cap.
        assertLe(share.recoupPaid(), share.recoupCap());
    }
}
