// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {BtcDonationRouter, BtcDonationForwarder} from "../src/BtcDonationForwarder.sol";
import {ISanctionsList} from "../src/DonationRouter.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockSanctionsB is ISanctionsList {
    mapping(address => bool) public isSanctioned;
    function set(address a, bool v) external { isSanctioned[a] = v; }
}

contract BtcDonationForwarderTest is Test {
    BtcDonationRouter r;
    MockERC20 usdc;
    MockERC20 cbbtc;
    MockERC20 junk;
    MockSanctionsB list;
    address admin = makeAddr("safe");
    address treasury = makeAddr("treasury");
    address charity = makeAddr("charity");
    address other = makeAddr("otherCharity");
    address keeper = makeAddr("keeper");

    function setUp() public {
        usdc = new MockERC20("USD Coin", "USDC", 6);
        cbbtc = new MockERC20("Coinbase Wrapped BTC", "cbBTC", 8);
        junk = new MockERC20("Junk", "JNK", 18);
        list = new MockSanctionsB();
        address[] memory toks = new address[](2);
        toks[0] = address(usdc);
        toks[1] = address(cbbtc);
        r = new BtcDonationRouter(admin, treasury, 250, list, toks);
        vm.startPrank(admin);
        r.setCharity(charity, true);
        r.setCharity(other, true);
        vm.stopPrank();
    }

    function _gateway(address to, MockERC20 t, uint256 amt) internal { t.mint(to, amt); } // stands in for a BOB Gateway delivery

    function test_addressIsKnownBeforeDeploy_andSplitsOnFirstFlush() public {
        address fwd = r.forwarderFor(charity);
        assertEq(fwd.code.length, 0);
        _gateway(fwd, usdc, 100e6);
        vm.prank(keeper);
        (uint256 amount, uint256 toCharity, uint256 fee) = r.flush(charity, address(usdc));
        assertEq(amount, 100e6);
        assertEq(toCharity, 97_500_000);
        assertEq(fee, 2_500_000);
        assertEq(usdc.balanceOf(charity), 97_500_000);
        assertEq(usdc.balanceOf(treasury), 2_500_000);
        assertEq(usdc.balanceOf(fwd), 0);
        assertGt(fwd.code.length, 0);
        assertEq(BtcDonationForwarder(fwd).charity(), charity);
    }

    function test_secondDonationReusesForwarder() public {
        address fwd = r.forwarderFor(charity);
        _gateway(fwd, usdc, 40e6);
        r.flush(charity, address(usdc));
        _gateway(fwd, usdc, 60e6);
        r.flush(charity, address(usdc));
        assertEq(usdc.balanceOf(charity), 97_500_000);
        assertEq(usdc.balanceOf(treasury), 2_500_000);
    }

    function test_cbBTC_andPerCharityIsolation() public {
        _gateway(r.forwarderFor(charity), cbbtc, 1e8);
        _gateway(r.forwarderFor(other), cbbtc, 2e8);
        assertTrue(r.forwarderFor(charity) != r.forwarderFor(other));
        r.flush(charity, address(cbbtc));
        assertEq(cbbtc.balanceOf(charity), 97_500_000);
        assertEq(cbbtc.balanceOf(other), 0, "other charity's gift untouched");
        r.flush(other, address(cbbtc));
        assertEq(cbbtc.balanceOf(other), 195_000_000);
    }

    function test_refusals() public {
        vm.expectRevert(BtcDonationRouter.NothingToFlush.selector);
        r.flush(charity, address(usdc));
        _gateway(r.forwarderFor(charity), junk, 1e18);
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.TokenNotAccepted.selector, address(junk)));
        r.flush(charity, address(junk));
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.InvalidCharity.selector, treasury));
        r.flush(treasury, address(usdc));
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.InvalidCharity.selector, address(0)));
        r.flush(address(0), address(usdc));
    }

    function test_sanctionedCharityWaits_thenFlushesWhenCleared() public {
        address fwd = r.forwarderFor(charity);
        _gateway(fwd, usdc, 10e6);
        list.set(charity, true);
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.Sanctioned.selector, charity));
        r.flush(charity, address(usdc));
        assertEq(usdc.balanceOf(fwd), 10e6, "funds stay put, nobody can redirect them");
        list.set(charity, false);
        r.flush(charity, address(usdc));
        assertEq(usdc.balanceOf(charity), 9_750_000);
    }

    function test_pause() public {
        _gateway(r.forwarderFor(charity), usdc, 10e6);
        vm.prank(admin);
        r.pause();
        vm.expectRevert();
        r.flush(charity, address(usdc));
        vm.prank(admin);
        r.unpause();
        r.flush(charity, address(usdc));
    }

    function test_onlyRouterCanSweep_andImplementationLocked() public {
        address fwd = r.forwarderFor(charity);
        _gateway(fwd, usdc, 10e6);
        r.flush(charity, address(usdc));
        _gateway(fwd, usdc, 10e6);
        vm.expectRevert(BtcDonationForwarder.OnlyRouter.selector);
        BtcDonationForwarder(fwd).sweep(IERC20(address(usdc)), keeper, 10_000);
        vm.expectRevert(BtcDonationForwarder.AlreadyInitialized.selector);
        BtcDonationForwarder(fwd).initialize(keeper);
        address impl = r.forwarderImplementation();
        vm.expectRevert(BtcDonationForwarder.AlreadyInitialized.selector);
        BtcDonationForwarder(impl).initialize(keeper);
    }

    function test_feeCapAndAdmin() public {
        vm.startPrank(admin);
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.FeeTooHigh.selector, 501));
        r.setFeeBps(501);
        r.setFeeBps(500);
        r.setTreasury(keeper);
        r.setToken(address(junk), true);
        vm.stopPrank();
        _gateway(r.forwarderFor(charity), junk, 1000);
        r.flush(charity, address(junk));
        assertEq(junk.balanceOf(keeper), 50);
        assertEq(junk.balanceOf(charity), 950);
        vm.expectRevert();
        vm.prank(keeper);
        r.setFeeBps(0);
    }

    function testFuzz_splitAddsUp(uint128 amt, uint16 bps) public {
        vm.assume(amt > 0);
        bps = uint16(bound(bps, 0, 500));
        vm.prank(admin);
        r.setFeeBps(bps);
        _gateway(r.forwarderFor(charity), usdc, amt);
        (uint256 amount, uint256 toCharity, uint256 fee) = r.flush(charity, address(usdc));
        assertEq(amount, amt);
        assertEq(toCharity + fee, amt);
        assertLe(fee, uint256(amt) * 500 / 10_000);
        assertEq(usdc.balanceOf(charity), toCharity);
    }

    // ---- Qodo #44 findings ----

    /// Finding 1: only verified charities can be paid, so a Donated event always names a verified charity.
    function test_unverifiedRecipientGetsNoAddressAndNoPayout() public {
        address stranger = makeAddr("stranger");
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.CharityNotVerified.selector, stranger));
        r.forwarderFor(stranger);
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.CharityNotVerified.selector, stranger));
        r.flush(stranger, address(usdc));
    }

    function test_onlyCuratorVerifies() public {
        vm.expectRevert();
        vm.prank(keeper);
        r.setCharity(keeper, true);
        bytes32 role = r.CURATOR_ROLE();
        vm.prank(admin);
        r.grantRole(role, keeper);
        vm.prank(keeper);
        r.setCharity(makeAddr("newCharity"), true);
        assertTrue(r.verifiedCharity(makeAddr("newCharity")));
    }

    function test_deverifiedCharityWaits_thenPaysWhenReverified() public {
        address fwd = r.forwarderFor(charity);
        _gateway(fwd, usdc, 10e6);
        vm.prank(admin);
        r.setCharity(charity, false);
        vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.CharityNotVerified.selector, charity));
        r.flush(charity, address(usdc));
        assertEq(usdc.balanceOf(fwd), 10e6, "funds wait, nobody can redirect them");
        vm.prank(admin);
        r.setCharity(charity, true);
        r.flush(charity, address(usdc));
        assertEq(usdc.balanceOf(charity), 9_750_000);
    }

    /// Finding 2: no donation address is handed out for a recipient flush could never pay.
    function test_unusableAddressesRejected() public {
        address impl = r.forwarderImplementation();
        address[4] memory bad = [address(0), address(r), treasury, impl];
        for (uint256 i = 0; i < bad.length; ++i) {
            vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.InvalidCharity.selector, bad[i]));
            r.forwarderFor(bad[i]);
            vm.expectRevert(abi.encodeWithSelector(BtcDonationRouter.InvalidCharity.selector, bad[i]));
            vm.prank(admin);
            r.setCharity(bad[i], true);
        }
    }
}
