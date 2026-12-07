// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {C4C} from "../src/token/C4C.sol";
import {C4CMigration} from "../src/token/C4CMigration.sol";
import {C4CDeployer} from "../src/token/C4CDeployer.sol";

contract C4CMigrationTest is Test {
    C4C token;
    C4CMigration migration;

    address safe = makeAddr("safe");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");
    address pool = makeAddr("pool-on-polygon");
    address relayer = makeAddr("relayer");
    address poolOwner = makeAddr("pool-owner-on-arbitrum");

    uint256 constant A = 100e18;
    uint256 constant B = 250e18;
    uint256 constant P = 4_000e18;

    bytes32 la;
    bytes32 lb;
    bytes32 lp;
    bytes32 root;

    function setUp() public {
        // The token's minter is the migration, whose address is known before it exists.
        address predicted = vm.computeCreateAddress(address(this), vm.getNonce(address(this)) + 1);
        token = new C4C(safe, predicted);
        migration = new C4CMigration(address(token), safe);
        assertEq(address(migration), predicted);

        la = migration.leafOf(alice, A, false);
        lb = migration.leafOf(bob, B, false);
        lp = migration.leafOf(pool, P, true);
        // Three leaves: root = H(H(la, lb), lp), pairs sorted as OpenZeppelin's tree and verifier do.
        root = _pair(_pair(la, lb), lp);
    }

    function _pair(bytes32 x, bytes32 y) internal pure returns (bytes32) {
        return x < y ? keccak256(abi.encodePacked(x, y)) : keccak256(abi.encodePacked(y, x));
    }

    function _proofAlice() internal view returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = lb;
        p[1] = lp;
    }

    function _proofBob() internal view returns (bytes32[] memory p) {
        p = new bytes32[](2);
        p[0] = la;
        p[1] = lp;
    }

    function _proofPool() internal view returns (bytes32[] memory p) {
        p = new bytes32[](1);
        p[0] = _pair(la, lb);
    }

    function _open() internal {
        vm.startPrank(safe);
        migration.setAllocation(root, A + B + P);
        migration.open();
        vm.stopPrank();
    }

    // ---- deployment

    function test_theDeployerContractWiresBothAndKeepsNothing() public {
        C4CDeployer d = new C4CDeployer(safe);
        C4C t = d.token();
        C4CMigration m = d.migration();
        assertTrue(t.hasRole(t.MINTER_ROLE(), address(m)));
        assertTrue(t.hasRole(t.DEFAULT_ADMIN_ROLE(), safe));
        assertTrue(m.hasRole(m.DEFAULT_ADMIN_ROLE(), safe));
        assertEq(address(m.token()), address(t));
        for (uint256 i = 0; i < 2; i++) {
            address who = i == 0 ? address(d) : address(this);
            assertFalse(t.hasRole(t.DEFAULT_ADMIN_ROLE(), who));
            assertFalse(t.hasRole(t.MINTER_ROLE(), who));
            assertFalse(m.hasRole(m.DEFAULT_ADMIN_ROLE(), who));
        }
        assertEq(t.totalSupply(), 0);
    }

    // ---- token

    function test_tokenMatchesTheOldOne() public view {
        assertEq(token.name(), "Crypto 4 A Cause Fund");
        assertEq(token.symbol(), "C4C");
        assertEq(token.decimals(), 18);
        assertEq(token.CAP(), 10_000_000_000e18);
        assertEq(token.totalSupply(), 0);
        assertEq(token.CLOCK_MODE(), "mode=timestamp");
    }

    function test_onlyTheMigrationMints_andTheSafeIsAdmin() public {
        assertTrue(token.hasRole(token.DEFAULT_ADMIN_ROLE(), safe));
        assertTrue(token.hasRole(token.MINTER_ROLE(), address(migration)));
        assertFalse(token.hasRole(token.DEFAULT_ADMIN_ROLE(), address(this)));
        assertFalse(token.hasRole(token.MINTER_ROLE(), address(this)));
        bytes32 minter = token.MINTER_ROLE();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, address(this), minter));
        token.mint(address(this), 1);
        // Even the admin Safe cannot mint without first granting itself the role, which is a visible on-chain act.
        vm.prank(safe);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, safe, minter));
        token.mint(safe, 1);
    }

    function test_capHolds() public {
        uint256 cap = token.CAP();
        vm.startPrank(address(migration));
        token.mint(alice, cap);
        vm.expectRevert(abi.encodeWithSelector(C4C.CapExceeded.selector, cap + 1, cap));
        token.mint(alice, 1);
        vm.stopPrank();
    }

    function test_votesFollowDelegation() public {
        _open();
        migration.claim(alice, A, _proofAlice());
        assertEq(token.getVotes(alice), 0);
        vm.prank(alice);
        token.delegate(alice);
        assertEq(token.getVotes(alice), A);
    }

    // ---- allocation lifecycle

    function test_nothingClaimableBeforeOpen() public {
        vm.prank(safe);
        migration.setAllocation(root, A + B + P);
        vm.expectRevert(C4CMigration.NotOpen.selector);
        migration.claim(alice, A, _proofAlice());
    }

    function test_onlyTheSafeSetsAndOpens() public {
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, address(this), bytes32(0)));
        migration.setAllocation(root, 1);
        vm.prank(safe);
        vm.expectRevert(C4CMigration.NoAllocation.selector);
        migration.open();
        vm.prank(safe);
        migration.setAllocation(root, A + B + P);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, address(this), bytes32(0)));
        migration.open();
    }

    function test_allocationCanBeReplacedUntilOpened_thenNever() public {
        vm.startPrank(safe);
        migration.setAllocation(bytes32(uint256(1)), 5);
        migration.setAllocation(root, A + B + P);
        migration.open();
        vm.expectRevert(C4CMigration.AlreadyOpen.selector);
        migration.setAllocation(bytes32(uint256(2)), 5);
        vm.expectRevert(C4CMigration.AlreadyOpen.selector);
        migration.open();
        vm.stopPrank();
    }

    // ---- wallet claims

    function test_walletClaimsOneToOne() public {
        _open();
        vm.prank(alice);
        migration.claim(alice, A, _proofAlice());
        assertEq(token.balanceOf(alice), A);
        assertEq(token.totalSupply(), A);
        assertEq(migration.totalClaimed(), A);
    }

    function test_aRelayerCanPayButTheTokensGoToTheHolder() public {
        _open();
        vm.prank(relayer);
        migration.claim(bob, B, _proofBob());
        assertEq(token.balanceOf(bob), B);
        assertEq(token.balanceOf(relayer), 0);
    }

    function test_noDoubleClaim() public {
        _open();
        migration.claim(alice, A, _proofAlice());
        vm.expectRevert(C4CMigration.AlreadyClaimed.selector);
        migration.claim(alice, A, _proofAlice());
    }

    function test_wrongAmountOrWrongAccountFails() public {
        _open();
        vm.expectRevert(C4CMigration.InvalidProof.selector);
        migration.claim(alice, A + 1, _proofAlice());
        vm.expectRevert(C4CMigration.InvalidProof.selector);
        migration.claim(relayer, A, _proofAlice());
        vm.expectRevert(C4CMigration.InvalidProof.selector);
        migration.claim(alice, A, _proofBob());
    }

    // ---- contract holders

    function test_aContractHoldersAllocationCannotBeClaimedDirectly() public {
        _open();
        vm.expectRevert(C4CMigration.NeedsAdmin.selector);
        migration.claim(pool, P, _proofPool());
        assertEq(token.balanceOf(pool), 0);
    }

    function test_theSafeDeliversAContractHoldersAllocation() public {
        _open();
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, relayer, bytes32(0)));
        vm.prank(relayer);
        migration.deliver(pool, P, relayer, _proofPool());

        vm.prank(safe);
        migration.deliver(pool, P, poolOwner, _proofPool());
        assertEq(token.balanceOf(poolOwner), P);
        vm.prank(safe);
        vm.expectRevert(C4CMigration.AlreadyClaimed.selector);
        migration.deliver(pool, P, poolOwner, _proofPool());
    }

    function test_theSafeCannotRedirectAWalletsAllocation() public {
        _open();
        vm.prank(safe);
        vm.expectRevert(C4CMigration.NotRedirectable.selector);
        migration.deliver(alice, A, safe, _proofAlice());
        migration.claim(alice, A, _proofAlice());
        assertEq(token.balanceOf(alice), A);
    }

    // ---- limits

    function test_neverMintsMoreThanTheAllocation() public {
        vm.startPrank(safe);
        migration.setAllocation(root, A + B); // total understated on purpose
        migration.open();
        vm.stopPrank();
        migration.claim(alice, A, _proofAlice());
        migration.claim(bob, B, _proofBob());
        vm.prank(safe);
        vm.expectRevert(C4CMigration.OverAllocated.selector);
        migration.deliver(pool, P, poolOwner, _proofPool());
        assertEq(token.totalSupply(), A + B);
    }

    function test_pauseStopsClaims() public {
        _open();
        vm.prank(safe);
        migration.pause();
        vm.expectRevert(Pausable.EnforcedPause.selector);
        migration.claim(alice, A, _proofAlice());
        vm.prank(safe);
        migration.unpause();
        migration.claim(alice, A, _proofAlice());
        assertEq(token.balanceOf(alice), A);
    }

    function test_everythingClaimedEqualsTheAllocation() public {
        _open();
        migration.claim(alice, A, _proofAlice());
        migration.claim(bob, B, _proofBob());
        vm.prank(safe);
        migration.deliver(pool, P, poolOwner, _proofPool());
        assertEq(token.totalSupply(), A + B + P);
        assertEq(migration.totalClaimed(), migration.totalAllocated());
    }
}
