// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {StrategicReserve} from "../src/StrategicReserve.sol";
import {SplitRouter} from "../src/SplitRouter.sol";
import {MockERC20} from "./mocks/MockERC20.sol";

contract SplitRouterTest is Test {
    StrategicReserve reserve;
    SplitRouter router;
    MockERC20 usdc;

    address admin = makeAddr("admin");
    address donor = makeAddr("donor");
    address charity = makeAddr("charity");

    uint256 constant UNIT = 1e6;

    function setUp() public {
        usdc = new MockERC20("USD Coin", "USDC", 6);
        reserve = new StrategicReserve(IERC20(address(usdc)), admin);
        router = new SplitRouter(reserve, admin, 1_000); // 10% to reserve
    }

    function _donate(uint256 amount) internal {
        usdc.mint(donor, amount);
        vm.startPrank(donor);
        usdc.approve(address(router), amount);
        router.donate(charity, amount);
        vm.stopPrank();
    }

    function test_Donate_splits90_10() public {
        _donate(1000 * UNIT);
        assertEq(usdc.balanceOf(charity), 900 * UNIT);
        assertEq(reserve.totalAssets(), 100 * UNIT);
        assertEq(reserve.principal(), 100 * UNIT);
    }

    function test_Donate_zeroReserveBps_allToCharity() public {
        vm.prank(admin);
        router.setReserveBps(0);
        _donate(1000 * UNIT);
        assertEq(usdc.balanceOf(charity), 1000 * UNIT);
        assertEq(reserve.totalAssets(), 0);
    }

    function test_Donate_noDustStranded() public {
        // odd amount that doesn't divide evenly
        _donate(1001); // 1001 wei-units, 10% = 100, charity = 901
        assertEq(usdc.balanceOf(charity), 901);
        assertEq(reserve.totalAssets(), 100);
        assertEq(usdc.balanceOf(address(router)), 0);
    }

    function test_SetReserveBps_rejectsAboveMax() public {
        vm.prank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(SplitRouter.ReserveBpsTooHigh.selector, 5_001, 5_000)
        );
        router.setReserveBps(5_001);
    }

    function test_SetReserveBps_configRoleOnly() public {
        vm.expectRevert();
        router.setReserveBps(2_000);
    }

    function test_Constructor_rejectsBpsAboveMax() public {
        vm.expectRevert(
            abi.encodeWithSelector(SplitRouter.ReserveBpsTooHigh.selector, 6_000, 5_000)
        );
        new SplitRouter(reserve, admin, 6_000);
    }

    function test_Donate_revertsOnZeroCharity() public {
        usdc.mint(donor, UNIT);
        vm.startPrank(donor);
        usdc.approve(address(router), UNIT);
        vm.expectRevert(SplitRouter.ZeroAddress.selector);
        router.donate(address(0), UNIT);
        vm.stopPrank();
    }

    function test_Pause_blocksDonate() public {
        vm.prank(admin);
        router.pause();
        usdc.mint(donor, UNIT);
        vm.startPrank(donor);
        usdc.approve(address(router), UNIT);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        router.donate(charity, UNIT);
        vm.stopPrank();
    }

    function test_TokenMatchesReserveAsset() public view {
        assertEq(address(router.token()), address(reserve.asset()));
    }

    function testFuzz_SplitConservesValue(uint96 amount, uint16 bps) public {
        amount = uint96(bound(amount, 1, 1e15));
        bps = uint16(bound(bps, 0, router.MAX_RESERVE_BPS()));
        vm.prank(admin);
        router.setReserveBps(bps);
        _donate(amount);
        // every unit lands somewhere; nothing stuck in the router
        assertEq(usdc.balanceOf(charity) + reserve.totalAssets(), amount);
        assertEq(usdc.balanceOf(address(router)), 0);
    }
}
