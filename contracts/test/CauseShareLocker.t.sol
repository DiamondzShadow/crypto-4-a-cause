// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {CauseShareLocker} from "../src/CauseShareLocker.sol";
import {CauseRoyaltyShare} from "../src/CauseRoyaltyShare.sol";
import {ComplianceRegistry} from "../src/ComplianceRegistry.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {FeeOnTransferERC20} from "./mocks/FeeOnTransferERC20.sol";

contract CauseShareLockerTest is Test {
    CauseShareLocker locker;
    MockERC20 rt; // a cause's Royalty Token (ERC-20), Story-side

    address admin = makeAddr("admin");
    address keeper = makeAddr("keeper");
    address causeWallet = makeAddr("causeWallet"); // holds the carved backer RT
    address storyRecipient = makeAddr("storyRecipient");

    uint256 constant UNIT = 1e6;

    function setUp() public {
        rt = new MockERC20("Cause X Royalty Token", "cxRT", 6);
        locker = new CauseShareLocker(admin);
        vm.startPrank(admin);
        locker.grantRole(locker.MESSENGER_ROLE(), keeper);
        vm.stopPrank();

        rt.mint(causeWallet, 1000 * UNIT);
    }

    function _lock(bytes32 ref, uint256 amount) internal {
        vm.startPrank(causeWallet);
        rt.approve(address(locker), amount);
        locker.lockShares(ref, address(rt), amount, causeWallet);
        vm.stopPrank();
    }

    function test_LockShares_pullsRtAndRecords() public {
        bytes32 ref = keccak256("cause-x/rt");
        _lock(ref, 400 * UNIT);

        assertEq(rt.balanceOf(address(locker)), 400 * UNIT);
        assertEq(locker.lockedOf(address(rt)), 400 * UNIT);
        (address t, uint256 amt,, bool exists) = locker.locks(ref);
        assertEq(t, address(rt));
        assertEq(amt, 400 * UNIT);
        assertTrue(exists);
    }

    function test_LockShares_refIdempotent() public {
        bytes32 ref = keccak256("cause-x/rt");
        _lock(ref, 100 * UNIT);
        vm.startPrank(causeWallet);
        rt.approve(address(locker), 100 * UNIT);
        vm.expectRevert(CauseShareLocker.RefExists.selector);
        locker.lockShares(ref, address(rt), 100 * UNIT, causeWallet);
        vm.stopPrank();
    }

    function test_ReleaseShares_bounded() public {
        _lock(keccak256("r"), 100 * UNIT);
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(CauseShareLocker.ExceedsLocked.selector, 101 * UNIT, 100 * UNIT));
        locker.releaseShares(address(rt), storyRecipient, 101 * UNIT);
    }

    function test_ReleaseShares_messengerOnly() public {
        _lock(keccak256("r"), 100 * UNIT);
        vm.expectRevert();
        locker.releaseShares(address(rt), storyRecipient, 1 * UNIT);
    }

    function test_LockThenPartialReleases() public {
        _lock(keccak256("r"), 100 * UNIT);
        vm.startPrank(keeper);
        locker.releaseShares(address(rt), storyRecipient, 60 * UNIT);
        locker.releaseShares(address(rt), storyRecipient, 40 * UNIT);
        vm.stopPrank();
        assertEq(locker.lockedOf(address(rt)), 0);
        assertEq(rt.balanceOf(storyRecipient), 100 * UNIT);
    }

    function test_LockShares_recordsReceivedNotRequested() public {
        FeeOnTransferERC20 feeRt = new FeeOnTransferERC20(100); // 1% transfer fee
        feeRt.mint(causeWallet, 1000 * UNIT);

        bytes32 ref = keccak256("fee-rt");
        vm.startPrank(causeWallet);
        feeRt.approve(address(locker), 400 * UNIT);
        locker.lockShares(ref, address(feeRt), 400 * UNIT, causeWallet);
        vm.stopPrank();

        // 1% burned in transit -> custody + accounting must reflect the 396 actually received
        uint256 received = 396 * UNIT;
        assertEq(feeRt.balanceOf(address(locker)), received);
        assertEq(locker.lockedOf(address(feeRt)), received);
        (, uint256 amt,,) = locker.locks(ref);
        assertEq(amt, received);
    }

    /// @notice Full bridge round-trip: lock RT on Story -> mint mirror on Polygon ->
    ///         backer burns mirror -> keeper releases RT on Story. Mirror stays 1:1 with locked RT.
    function test_Bridge_endToEnd() public {
        // Polygon side
        MockERC20 usdc = new MockERC20("USD Coin", "USDC", 6);
        ComplianceRegistry compliance = new ComplianceRegistry(admin);
        CauseRoyaltyShare share = new CauseRoyaltyShare(
            "Cause X Backer", "cbX", IERC20(address(usdc)), compliance, admin, address(0xCA5E), 500, 1_000 * UNIT
        );
        address backer = makeAddr("backer");
        vm.startPrank(admin);
        compliance.grantRole(compliance.COMPLIANCE_ROLE(), admin);
        compliance.setStatus(backer, compliance.KYC());
        share.grantRole(share.MESSENGER_ROLE(), keeper);
        vm.stopPrank();

        bytes32 ref = keccak256(abi.encode("cause-x", address(rt)));

        // 1. carved RT locked on Story
        _lock(ref, 300 * UNIT);
        assertEq(locker.lockedOf(address(rt)), 300 * UNIT);

        // 2. keeper mirrors it 1:1 to the backer on Polygon
        vm.prank(keeper);
        share.mintMirror(ref, backer, 300 * UNIT);
        assertEq(share.balanceOf(backer), 300 * UNIT);

        // 3. backer redeems: burns mirror, signalling release to a Story wallet
        vm.prank(backer);
        share.burnAndRelease(300 * UNIT, storyRecipient);
        assertEq(share.balanceOf(backer), 0);

        // 4. keeper releases the underlying RT on Story
        vm.prank(keeper);
        locker.releaseShares(address(rt), storyRecipient, 300 * UNIT);
        assertEq(rt.balanceOf(storyRecipient), 300 * UNIT);
        assertEq(locker.lockedOf(address(rt)), 0); // fully unwound, nothing unbacked
    }
}
