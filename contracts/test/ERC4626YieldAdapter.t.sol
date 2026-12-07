// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {ERC4626YieldAdapter} from "../src/adapters/ERC4626YieldAdapter.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {MockERC4626} from "./mocks/MockERC4626.sol";

contract ERC4626YieldAdapterTest is Test {
    MockERC20 usdc;
    MockERC4626 vault;
    ERC4626YieldAdapter adapter;

    address owner = makeAddr("ownerReserve");
    address stranger = makeAddr("stranger");

    uint256 constant UNIT = 1e6;

    function setUp() public {
        usdc = new MockERC20("USD Coin", "USDC", 6);
        vault = new MockERC4626(IERC20(address(usdc)));
        adapter = new ERC4626YieldAdapter(vault, owner);
    }

    function test_DepositAndTotalAssets() public {
        usdc.mint(owner, 1000 * UNIT);
        vm.startPrank(owner);
        usdc.approve(address(adapter), 1000 * UNIT);
        adapter.deposit(1000 * UNIT);
        vm.stopPrank();
        assertEq(adapter.totalAssets(), 1000 * UNIT);
    }

    function test_TotalAssetsTracksYield() public {
        usdc.mint(owner, 1000 * UNIT);
        vm.startPrank(owner);
        usdc.approve(address(adapter), 1000 * UNIT);
        adapter.deposit(1000 * UNIT);
        vm.stopPrank();

        usdc.mint(address(vault), 200 * UNIT); // yield
        // ERC-4626 rounds convertToAssets down by up to 1 wei
        assertApproxEqAbs(adapter.totalAssets(), 1200 * UNIT, 1);
    }

    function test_WithdrawGoesToOwner() public {
        usdc.mint(owner, 1000 * UNIT);
        vm.startPrank(owner);
        usdc.approve(address(adapter), 1000 * UNIT);
        adapter.deposit(1000 * UNIT);
        adapter.withdraw(400 * UNIT);
        vm.stopPrank();
        assertEq(usdc.balanceOf(owner), 400 * UNIT);
        assertEq(adapter.totalAssets(), 600 * UNIT);
    }

    function test_WithdrawAll() public {
        usdc.mint(owner, 1000 * UNIT);
        vm.startPrank(owner);
        usdc.approve(address(adapter), 1000 * UNIT);
        adapter.deposit(1000 * UNIT);
        vm.stopPrank();
        usdc.mint(address(vault), 100 * UNIT);

        vm.prank(owner);
        uint256 out = adapter.withdrawAll();
        assertApproxEqAbs(out, 1100 * UNIT, 1);
        assertApproxEqAbs(usdc.balanceOf(owner), 1100 * UNIT, 1);
        assertEq(adapter.totalAssets(), 0);
    }

    function test_OnlyOwnerCanDeposit() public {
        usdc.mint(stranger, 100 * UNIT);
        vm.startPrank(stranger);
        usdc.approve(address(adapter), 100 * UNIT);
        vm.expectRevert();
        adapter.deposit(100 * UNIT);
        vm.stopPrank();
    }

    function test_OnlyOwnerCanWithdraw() public {
        vm.prank(stranger);
        vm.expectRevert();
        adapter.withdraw(1);
    }

    function test_AssetView() public view {
        assertEq(address(adapter.asset()), address(usdc));
    }
}
