// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {DonationRouter, ISanctionsList} from "../src/DonationRouter.sol";

contract MockSanctions is ISanctionsList {
    mapping(address => bool) public isSanctioned;
    function set(address a, bool v) external { isSanctioned[a] = v; }
}

contract MockUSDC is ERC20, ERC20Permit {
    constructor() ERC20("USD Coin", "USDC") ERC20Permit("USD Coin") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract DonationRouterTest is Test {
    MockUSDC usdc;
    DonationRouter router;
    MockSanctions list;
    address safe = makeAddr("safe");
    address treasury = makeAddr("treasury");
    address charity = makeAddr("charity");
    uint256 donorKey = 0xD0;
    address donor;

    function setUp() public {
        donor = vm.addr(donorKey);
        usdc = new MockUSDC();
        list = new MockSanctions();
        router = new DonationRouter(usdc, safe, treasury, 250, list);
        usdc.mint(donor, 1_000e6);
    }

    function test_splits_two_and_a_half_percent() public {
        vm.startPrank(donor);
        usdc.approve(address(router), 100e6);
        vm.expectEmit(address(router));
        emit DonationRouter.Donated(donor, charity, bytes32("ref1"), 100e6, 97.5e6, 2.5e6);
        router.donate(charity, 100e6, bytes32("ref1"));
        vm.stopPrank();
        assertEq(usdc.balanceOf(charity), 97.5e6);
        assertEq(usdc.balanceOf(treasury), 2.5e6);
        assertEq(usdc.balanceOf(address(router)), 0);
        assertEq(usdc.balanceOf(donor), 900e6);
    }

    function test_rounding_favors_charity() public {
        (uint256 toCharity, uint256 fee) = router.quote(39); // 0.975 of a fee unit rounds down to 0
        assertEq(fee, 0);
        assertEq(toCharity, 39);
    }

    function test_permit_donation_in_one_call() public {
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", usdc.DOMAIN_SEPARATOR(), keccak256(abi.encode(
            keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
            donor, address(router), 50e6, usdc.nonces(donor), deadline))));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(donorKey, digest);
        // Someone front-runs the permit: the donation still goes through on the allowance it set.
        usdc.permit(donor, address(router), 50e6, deadline, v, r, s);
        vm.prank(donor);
        router.donateWithPermit(charity, 50e6, bytes32("ref2"), deadline, v, r, s);
        assertEq(usdc.balanceOf(charity), 48.75e6);
        assertEq(usdc.balanceOf(treasury), 1.25e6);
    }

    function test_refuses_bad_input() public {
        vm.startPrank(donor);
        usdc.approve(address(router), type(uint256).max);
        vm.expectRevert(DonationRouter.ZeroAmount.selector);
        router.donate(charity, 0, 0);
        vm.expectRevert(DonationRouter.ZeroAddress.selector);
        router.donate(address(0), 1e6, 0);
        vm.expectRevert(DonationRouter.SelfDonation.selector);
        router.donate(treasury, 1e6, 0);
        vm.stopPrank();
    }

    function test_fee_capped_and_admin_only() public {
        vm.expectRevert(abi.encodeWithSelector(DonationRouter.FeeTooHigh.selector, 501));
        new DonationRouter(usdc, safe, treasury, 501, list);
        bytes32 role = router.DEFAULT_ADMIN_ROLE();
        vm.prank(donor);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, donor, role));
        router.setFeeBps(0);
        vm.startPrank(safe);
        vm.expectRevert(abi.encodeWithSelector(DonationRouter.FeeTooHigh.selector, 600));
        router.setFeeBps(600);
        router.setFeeBps(300);
        router.setTreasury(makeAddr("newTreasury"));
        vm.stopPrank();
        assertEq(router.feeBps(), 300);
    }

    function test_sanctioned_donor_or_charity_refused() public {
        vm.prank(donor);
        usdc.approve(address(router), 10e6);
        list.set(charity, true);
        vm.prank(donor);
        vm.expectRevert(abi.encodeWithSelector(DonationRouter.Sanctioned.selector, charity));
        router.donate(charity, 1e6, 0);
        list.set(charity, false);
        list.set(donor, true);
        vm.prank(donor);
        vm.expectRevert(abi.encodeWithSelector(DonationRouter.Sanctioned.selector, donor));
        router.donate(charity, 1e6, 0);
        // The Safe can switch the check off (e.g. if the list contract is ever retired).
        vm.prank(safe);
        router.setSanctionsList(ISanctionsList(address(0)));
        vm.prank(donor);
        router.donate(charity, 1e6, 0);
        assertEq(usdc.balanceOf(charity), 0.975e6);
    }

    function test_pause_blocks_donations() public {
        vm.prank(safe);
        router.pause();
        vm.startPrank(donor);
        usdc.approve(address(router), 1e6);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        router.donate(charity, 1e6, 0);
        vm.stopPrank();
    }

    function testFuzz_value_is_conserved(uint96 amount, uint16 bps) public {
        bps = uint16(bound(bps, 0, 500));
        amount = uint96(bound(amount, 1, 1_000e6));
        vm.prank(safe);
        router.setFeeBps(bps);
        vm.startPrank(donor);
        usdc.approve(address(router), amount);
        router.donate(charity, amount, 0);
        vm.stopPrank();
        assertEq(usdc.balanceOf(charity) + usdc.balanceOf(treasury), amount);
        assertLe(usdc.balanceOf(treasury), (uint256(amount) * 500) / 10_000);
    }
}
