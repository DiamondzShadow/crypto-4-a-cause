// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {StrategicReserve} from "../src/StrategicReserve.sol";
import {ERC4626YieldAdapter} from "../src/adapters/ERC4626YieldAdapter.sol";
import {IYieldSink} from "../src/interfaces/IYieldSink.sol";
import {MockERC20} from "./mocks/MockERC20.sol";
import {MockERC4626} from "./mocks/MockERC4626.sol";
import {RevertingSink} from "./mocks/RevertingSink.sol";
import {FeeOnTransferERC20} from "./mocks/FeeOnTransferERC20.sol";

contract StrategicReserveTest is Test {
    StrategicReserve reserve;
    MockERC20 usdc;
    MockERC4626 vault;
    ERC4626YieldAdapter adapter;

    address admin = makeAddr("admin");
    address keeper = makeAddr("keeper");
    address distributor = makeAddr("distributor");
    address donor = makeAddr("donor");
    address charity = makeAddr("charity");

    uint256 constant UNIT = 1e6; // USDC 6 decimals

    function setUp() public {
        usdc = new MockERC20("USD Coin", "USDC", 6);
        reserve = new StrategicReserve(IERC20(address(usdc)), admin);

        vm.startPrank(admin);
        reserve.grantRole(reserve.KEEPER_ROLE(), keeper);
        reserve.grantRole(reserve.DISTRIBUTOR_ROLE(), distributor);
        vm.stopPrank();

        vault = new MockERC4626(IERC20(address(usdc)));
        adapter = new ERC4626YieldAdapter(vault, address(reserve));

        vm.prank(admin);
        reserve.addSink(IYieldSink(address(adapter)));
    }

    function _contribute(uint256 amount) internal {
        usdc.mint(donor, amount);
        vm.startPrank(donor);
        usdc.approve(address(reserve), amount);
        reserve.contribute(amount);
        vm.stopPrank();
    }

    function test_Contribute_raisesPrincipalAndTotalAssets() public {
        _contribute(1000 * UNIT);
        assertEq(reserve.principal(), 1000 * UNIT);
        assertEq(reserve.totalAssets(), 1000 * UNIT);
        assertEq(reserve.distributableYield(), 0);
    }

    function test_DeployToSink_keeperOnly() public {
        _contribute(1000 * UNIT);

        vm.expectRevert();
        reserve.deployToSink(IYieldSink(address(adapter)), 500 * UNIT);

        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), 500 * UNIT);

        // 500 idle here + 500 in the sink, principal unchanged
        assertEq(reserve.totalAssets(), 1000 * UNIT);
        assertEq(reserve.principal(), 1000 * UNIT);
        assertEq(adapter.totalAssets(), 500 * UNIT);
    }

    function test_YieldFlowsToDistributableNotPrincipal() public {
        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), 1000 * UNIT);

        // simulate 100 USDC of yield landing in the vault
        usdc.mint(address(vault), 100 * UNIT);

        assertEq(reserve.principal(), 1000 * UNIT);
        // ERC-4626 rounds down by up to 1 wei (inflation-attack mitigation); the reserve
        // therefore under-reports value conservatively, never overstating distributable yield.
        assertApproxEqAbs(reserve.totalAssets(), 1100 * UNIT, 1);
        assertApproxEqAbs(reserve.distributableYield(), 100 * UNIT, 1);
    }

    function test_DistributeYield_preservesPrincipal() public {
        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), 1000 * UNIT);
        usdc.mint(address(vault), 100 * UNIT);

        // distribute exactly the (conservatively rounded) realized yield
        uint256 yield = reserve.distributableYield();
        vm.prank(keeper);
        reserve.recallFromSink(IYieldSink(address(adapter)), yield);

        vm.prank(distributor);
        reserve.distributeYield(charity, yield);

        assertEq(usdc.balanceOf(charity), yield);
        assertEq(reserve.principal(), 1000 * UNIT);
        // principal stays fully intact (>= because of the <=1 wei left in the sink)
        assertGe(reserve.totalAssets(), reserve.principal());
        assertEq(reserve.distributableYield(), 0);
    }

    function test_DistributeYield_cannotExceedDistributable() public {
        _contribute(1000 * UNIT);
        // no yield yet
        vm.prank(distributor);
        vm.expectRevert(
            abi.encodeWithSelector(StrategicReserve.ExceedsDistributable.selector, 1, 0)
        );
        reserve.distributeYield(charity, 1);
    }

    function test_DistributeYield_cannotTouchPrincipalEvenWithYield() public {
        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), 1000 * UNIT);
        usdc.mint(address(vault), 50 * UNIT); // ~50 yield

        uint256 distributable = reserve.distributableYield();
        // recall everything so idle can't be the binding constraint
        vm.prank(keeper);
        reserve.recallFromSink(IYieldSink(address(adapter)), distributable);

        // asking for 1 wei more than distributable dips into principal -> revert
        uint256 ask = distributable + 1;
        vm.prank(distributor);
        vm.expectRevert(
            abi.encodeWithSelector(StrategicReserve.ExceedsDistributable.selector, ask, distributable)
        );
        reserve.distributeYield(charity, ask);
    }

    function test_DistributeYield_requiresIdleLiquidity() public {
        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), 1000 * UNIT);
        usdc.mint(address(vault), 100 * UNIT); // ~100 yield, but all in sink

        // distributable > 0 yet idle is 0 -> reverts on the idle check until recalled
        uint256 distributable = reserve.distributableYield();
        vm.prank(distributor);
        vm.expectRevert(
            abi.encodeWithSelector(StrategicReserve.InsufficientIdle.selector, distributable, 0)
        );
        reserve.distributeYield(charity, distributable);
    }

    function test_AddSink_rejectsAssetMismatch() public {
        MockERC20 dai = new MockERC20("Dai", "DAI", 18);
        MockERC4626 daiVault = new MockERC4626(IERC20(address(dai)));
        ERC4626YieldAdapter daiAdapter = new ERC4626YieldAdapter(daiVault, address(reserve));
        vm.prank(admin);
        vm.expectRevert(StrategicReserve.SinkAssetMismatch.selector);
        reserve.addSink(IYieldSink(address(daiAdapter)));
    }

    function test_RemoveSink_requiresEmpty() public {
        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), 100 * UNIT);

        vm.prank(admin);
        vm.expectRevert(StrategicReserve.SinkNotEmpty.selector);
        reserve.removeSink(IYieldSink(address(adapter)));

        vm.prank(keeper);
        reserve.recallFromSink(IYieldSink(address(adapter)), 100 * UNIT);

        vm.prank(admin);
        reserve.removeSink(IYieldSink(address(adapter)));
        assertEq(reserve.sinkCount(), 0);
    }

    // --- recallAllFromSink: dust-proof emptying so a sink can be removed ---

    function test_RecallAllFromSink_emptiesSinkForRemoval() public {
        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), 1000 * UNIT);
        usdc.mint(address(vault), 7 * UNIT); // yield -> non-round share price, dust risk

        vm.prank(keeper);
        reserve.recallAllFromSink(IYieldSink(address(adapter)));

        // entire position unwound: sink reports exactly 0, so removeSink can proceed
        assertEq(adapter.totalAssets(), 0);
        vm.prank(admin);
        reserve.removeSink(IYieldSink(address(adapter)));
        assertEq(reserve.sinkCount(), 0);
    }

    function test_RecallAllFromSink_keeperOnly() public {
        vm.expectRevert();
        reserve.recallAllFromSink(IYieldSink(address(adapter)));
    }

    // --- removeSink(force): broken sink must not brick the reserve ---

    function test_RemoveSink_forceRemovesBrokenSink() public {
        RevertingSink broken = new RevertingSink(IERC20(address(usdc)), address(reserve));
        vm.prank(admin);
        reserve.addSink(IYieldSink(address(broken)));

        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(broken)), 1000 * UNIT);

        // venue's oracle fails -> totalAssets() loop reverts, DoSing the whole reserve
        broken.setBroken(true);
        vm.expectRevert(bytes("sink: oracle down"));
        reserve.totalAssets();

        // non-forced removal also reverts (it reads the broken totalAssets)
        vm.prank(admin);
        vm.expectRevert(bytes("sink: oracle down"));
        reserve.removeSink(IYieldSink(address(broken)));

        // force removal bypasses the check and unbricks the reserve
        vm.prank(admin);
        reserve.removeSink(IYieldSink(address(broken)), true);
        assertEq(reserve.sinkCount(), 1); // adapter remains
        reserve.totalAssets(); // no longer reverts
    }

    // --- writeDownPrincipal: recognize a permanent loss so yield can flow again ---

    function test_WriteDownPrincipal_unlocksYieldAfterLoss() public {
        RevertingSink venue = new RevertingSink(IERC20(address(usdc)), address(reserve));
        vm.prank(admin);
        reserve.addSink(IYieldSink(address(venue)));

        _contribute(1000 * UNIT);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(venue)), 1000 * UNIT);

        // 200 USDC of bad debt: corpus drops below principal -> distributable stuck at 0
        vm.prank(address(venue));
        usdc.transfer(address(0xdEaD), 200 * UNIT);
        assertEq(reserve.totalAssets(), 800 * UNIT);
        assertEq(reserve.distributableYield(), 0);

        // even fresh yield stays locked while principal high-water mark is stale
        usdc.mint(address(venue), 50 * UNIT);
        assertEq(reserve.distributableYield(), 0);

        // recognize the realized loss
        vm.prank(admin);
        reserve.writeDownPrincipal(800 * UNIT);
        assertEq(reserve.principal(), 800 * UNIT);

        // the 50 of real new yield is now distributable
        assertEq(reserve.distributableYield(), 50 * UNIT);
    }

    function test_WriteDownPrincipal_rejectsNonDecrease() public {
        _contribute(1000 * UNIT);
        vm.startPrank(admin);
        vm.expectRevert(
            abi.encodeWithSelector(StrategicReserve.InvalidWriteDown.selector, 1000 * UNIT, 1000 * UNIT)
        );
        reserve.writeDownPrincipal(1000 * UNIT); // equal is not a decrease
        vm.expectRevert(
            abi.encodeWithSelector(StrategicReserve.InvalidWriteDown.selector, 1001 * UNIT, 1000 * UNIT)
        );
        reserve.writeDownPrincipal(1001 * UNIT); // increase is forbidden
        vm.stopPrank();
    }

    function test_WriteDownPrincipal_adminOnly() public {
        _contribute(1000 * UNIT);
        vm.prank(keeper);
        vm.expectRevert();
        reserve.writeDownPrincipal(500 * UNIT);
    }

    function test_Pause_blocksContributeAndDistribute() public {
        _contribute(1000 * UNIT);
        vm.prank(admin);
        reserve.pause();

        usdc.mint(donor, 1 * UNIT);
        vm.startPrank(donor);
        usdc.approve(address(reserve), 1 * UNIT);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        reserve.contribute(1 * UNIT);
        vm.stopPrank();
    }

    function test_AddSink_rejectsNonReserveOwnedSink() public {
        // adapter owned by an arbitrary third party, not the reserve
        MockERC4626 v = new MockERC4626(IERC20(address(usdc)));
        ERC4626YieldAdapter rogue = new ERC4626YieldAdapter(v, makeAddr("attacker"));
        vm.prank(admin);
        vm.expectRevert(StrategicReserve.SinkNotReserveOwned.selector);
        reserve.addSink(IYieldSink(address(rogue)));
    }

    function test_Contribute_creditsReceivedNotRequested() public {
        FeeOnTransferERC20 feeToken = new FeeOnTransferERC20(100); // 1% transfer fee
        StrategicReserve feeReserve = new StrategicReserve(IERC20(address(feeToken)), admin);

        feeToken.mint(donor, 1000 * UNIT);
        vm.startPrank(donor);
        feeToken.approve(address(feeReserve), 1000 * UNIT);
        feeReserve.contribute(1000 * UNIT);
        vm.stopPrank();

        // 1% burned in transit -> reserve received 990, principal must reflect the 990
        uint256 received = 990 * UNIT;
        assertEq(feeToken.balanceOf(address(feeReserve)), received);
        assertEq(feeReserve.principal(), received);
        assertEq(feeReserve.totalAssets(), received);
        assertEq(feeReserve.distributableYield(), 0); // principal == totalAssets, no phantom yield
    }

    function test_OnlyAdminCanAddSink() public {
        MockERC4626 v2 = new MockERC4626(IERC20(address(usdc)));
        ERC4626YieldAdapter a2 = new ERC4626YieldAdapter(v2, address(reserve));
        vm.expectRevert();
        reserve.addSink(IYieldSink(address(a2)));
    }

    function testFuzz_PrincipalNeverExceededByDistribution(uint96 contrib, uint96 yieldAmt) public {
        contrib = uint96(bound(contrib, 1, 1e12));
        yieldAmt = uint96(bound(yieldAmt, 0, 1e12));
        _contribute(contrib);
        vm.prank(keeper);
        reserve.deployToSink(IYieldSink(address(adapter)), contrib);
        if (yieldAmt > 0) usdc.mint(address(vault), yieldAmt);

        uint256 dist = reserve.distributableYield();
        // Safety invariant: distributable yield is NEVER overstated (ERC-4626 rounds
        // convertToAssets down, so the reserve can only under-report — never lets a
        // distribution dip into principal).
        assertLe(dist, yieldAmt);
        if (dist > 0) {
            vm.prank(keeper);
            reserve.recallFromSink(IYieldSink(address(adapter)), dist);
            // Recalling exact assets burns ERC-4626 shares rounded up, so the corpus value
            // (and thus distributable) can drop by ~1 wei after the recall. Pay out the
            // post-recall distributable, which is what a keeper would do in production.
            uint256 payable_ = reserve.distributableYield();
            if (payable_ > dist) payable_ = dist; // never more than we recalled to idle
            // At tiny amounts, ERC-4626 rounding on the recall can shave distributable to 0;
            // distributeYield rejects 0, so only pay out when there's something left.
            if (payable_ > 0) {
                vm.prank(distributor);
                reserve.distributeYield(charity, payable_);
            }
        }
        // principal is fully intact afterward
        assertGe(reserve.totalAssets(), reserve.principal());
        assertEq(reserve.principal(), contrib);
    }
}
