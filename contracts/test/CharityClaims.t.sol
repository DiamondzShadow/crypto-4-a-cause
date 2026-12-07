// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {ISanctionsList} from "../src/DonationRouter.sol";
import {CharityClaims, IC4CLockView} from "../src/CharityClaims.sol";
import {C4CLock} from "../src/C4CLock.sol";
import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {IERC721} from "@openzeppelin/contracts/token/ERC721/IERC721.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract ClaimsC4C is ERC20 {
    constructor() ERC20("Crypto 4 A Cause Fund", "C4C") {}
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract ClaimsPass is ERC721 {
    constructor() ERC721("Pass", "P") {}
}

/// A contract wallet (EIP-1271) that accepts one owner's signatures.
contract ClaimsSmartWallet {
    address public owner;
    constructor(address o) { owner = o; }
    function isValidSignature(bytes32 h, bytes calldata sig) external view returns (bytes4) {
        (bytes32 r, bytes32 s, uint8 v) = abi.decode(sig, (bytes32, bytes32, uint8));
        return ecrecover(h, v, r, s) == owner ? bytes4(0x1626ba7e) : bytes4(0xffffffff);
    }
}

contract ClaimsSanctions is ISanctionsList {
    mapping(address => bool) public isSanctioned;
    function set(address a, bool v) external { isSanctioned[a] = v; }
}

contract ClaimsUSDC is ERC20, ERC20Permit {
    constructor() ERC20("USD Coin", "USDC") ERC20Permit("USD Coin") {}
    function decimals() public pure override returns (uint8) { return 6; }
    function mint(address to, uint256 a) external { _mint(to, a); }
}

contract CharityClaimsTest is Test {
    ClaimsUSDC usdc;
    CharityClaims claims;
    ClaimsSanctions list;
    ClaimsC4C c4c;
    C4CLock lockC;
    uint256 charityKey = 0xC4A;
    address safe = makeAddr("safe");
    address treasury = makeAddr("treasury");
    address charity;
    address other = makeAddr("other");
    uint256 donorKey = 0xD0;
    address donor;

    function setUp() public {
        donor = vm.addr(donorKey);
        charity = vm.addr(charityKey);
        usdc = new ClaimsUSDC();
        list = new ClaimsSanctions();
        c4c = new ClaimsC4C();
        lockC = new C4CLock(IERC20(address(c4c)), IERC721(address(new ClaimsPass())));
        claims = new CharityClaims(usdc, IC4CLockView(address(lockC)), safe, treasury, 250, 200, 1_000_000e18, list);
        usdc.mint(donor, 1_000e6);
        vm.prank(donor);
        usdc.approve(address(claims), type(uint256).max);
    }

    function _give(uint256 amount) internal returns (uint256 id) {
        vm.prank(donor);
        id = claims.donate(charity, amount, bytes32("ref"));
    }

    function _ids(uint256 a) internal pure returns (uint256[] memory ids) {
        ids = new uint256[](1);
        ids[0] = a;
    }

    function _ids(uint256 a, uint256 b) internal pure returns (uint256[] memory ids) {
        ids = new uint256[](2);
        ids[0] = a;
        ids[1] = b;
    }

    function test_gift_waits_in_contract_not_with_anyone() public {
        vm.expectEmit(address(claims));
        emit CharityClaims.Donated(1, donor, charity, bytes32("ref"), 100e6, 250);
        uint256 id = _give(100e6);
        assertEq(id, 1);
        assertEq(usdc.balanceOf(address(claims)), 100e6);
        assertEq(usdc.balanceOf(charity), 0);
        assertEq(usdc.balanceOf(treasury), 0);
        assertEq(claims.outstanding(), 100e6);
    }

    function test_claim_pays_fee_and_charity() public {
        uint256 a = _give(100e6);
        uint256 b = _give(40e6);
        (uint256 q, uint256 qf) = claims.quoteClaim(charity, _ids(a, b));
        assertEq(q, 136.5e6);
        assertEq(qf, 3.5e6);
        vm.prank(charity);
        (uint256 toCharity, uint256 fee) = claims.claim(_ids(a, b), charity);
        assertEq(toCharity, 136.5e6);
        assertEq(fee, 3.5e6);
        assertEq(usdc.balanceOf(charity), 136.5e6);
        assertEq(usdc.balanceOf(treasury), 3.5e6);
        assertEq(usdc.balanceOf(address(claims)), 0);
        assertEq(claims.outstanding(), 0);
    }

    function test_claim_to_another_wallet() public {
        uint256 a = _give(100e6);
        vm.prank(charity);
        claims.claim(_ids(a), other);
        assertEq(usdc.balanceOf(other), 97.5e6);
    }

    function test_only_the_charity_claims() public {
        uint256 a = _give(100e6);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotYourGift.selector, a));
        vm.prank(other);
        claims.claim(_ids(a), other);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotYourGift.selector, a));
        vm.prank(safe);
        claims.claim(_ids(a), safe);
    }

    function test_no_double_claim() public {
        uint256 a = _give(100e6);
        vm.startPrank(charity);
        claims.claim(_ids(a), charity);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotWaiting.selector, a));
        claims.claim(_ids(a), charity);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotWaiting.selector, a));
        claims.claim(_ids(a, a), charity);
        vm.stopPrank();
    }

    function test_duplicate_id_in_one_batch_reverts() public {
        uint256 a = _give(100e6);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotWaiting.selector, a));
        vm.prank(charity);
        claims.claim(_ids(a, a), charity);
    }

    function test_fee_is_fixed_when_given() public {
        uint256 a = _give(100e6);
        vm.prank(safe);
        claims.setFeeBps(500);
        uint256 b = _give(100e6);
        vm.prank(charity);
        (, uint256 fee) = claims.claim(_ids(a, b), charity);
        assertEq(fee, 2.5e6 + 5e6);
    }

    function test_fee_cap() public {
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.FeeTooHigh.selector, 501));
        vm.prank(safe);
        claims.setFeeBps(501);
    }

    function test_donor_reclaims_only_after_a_year() public {
        uint256 a = _give(100e6);
        uint256 at = block.timestamp + 365 days;
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.TooEarly.selector, a, at));
        vm.prank(donor);
        claims.reclaim(_ids(a));
        vm.warp(at);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotYourGift.selector, a));
        vm.prank(other);
        claims.reclaim(_ids(a));
        vm.prank(donor);
        claims.reclaim(_ids(a));
        assertEq(usdc.balanceOf(donor), 1_000e6);
        assertEq(claims.outstanding(), 0);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotWaiting.selector, a));
        vm.prank(charity);
        claims.claim(_ids(a), charity);
    }

    function test_charity_can_still_claim_after_a_year_if_donor_didnt_reclaim() public {
        uint256 a = _give(100e6);
        vm.warp(block.timestamp + 400 days);
        vm.prank(charity);
        claims.claim(_ids(a), charity);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.NotWaiting.selector, a));
        vm.prank(donor);
        claims.reclaim(_ids(a));
    }

    function test_pause_stops_new_gifts_but_not_claims() public {
        uint256 a = _give(100e6);
        vm.prank(safe);
        claims.pause();
        vm.expectRevert(Pausable.EnforcedPause.selector);
        vm.prank(donor);
        claims.donate(charity, 1e6, bytes32(0));
        vm.prank(charity);
        claims.claim(_ids(a), charity);
        assertEq(usdc.balanceOf(charity), 97.5e6);
    }

    function test_admin_only() public {
        vm.expectRevert(
            abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, other, bytes32(0))
        );
        vm.prank(other);
        claims.setTreasury(other);
    }

    function test_rescue_never_touches_gifts() public {
        _give(100e6);
        vm.expectRevert(CharityClaims.ZeroAmount.selector);
        vm.prank(safe);
        claims.rescueExcess(safe);
        usdc.mint(address(claims), 7e6); // sent directly, not through donate
        vm.prank(safe);
        claims.rescueExcess(other);
        assertEq(usdc.balanceOf(other), 7e6);
        assertEq(usdc.balanceOf(address(claims)), 100e6);
    }

    function test_sanctions() public {
        list.set(charity, true);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.Sanctioned.selector, charity));
        vm.prank(donor);
        claims.donate(charity, 1e6, bytes32(0));
        list.set(charity, false);
        uint256 a = _give(10e6);
        list.set(other, true);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.Sanctioned.selector, other));
        vm.prank(charity);
        claims.claim(_ids(a), other);
    }

    function test_refuses_bad_gifts() public {
        vm.startPrank(donor);
        vm.expectRevert(CharityClaims.ZeroAmount.selector);
        claims.donate(charity, 0, bytes32(0));
        vm.expectRevert(CharityClaims.SelfDonation.selector);
        claims.donate(treasury, 1e6, bytes32(0));
        vm.expectRevert(CharityClaims.SelfDonation.selector);
        claims.donate(donor, 1e6, bytes32(0));
        vm.expectRevert(CharityClaims.ZeroAddress.selector);
        claims.donate(address(0), 1e6, bytes32(0));
        vm.stopPrank();
        vm.expectRevert(CharityClaims.BadBatch.selector);
        vm.prank(charity);
        claims.claim(new uint256[](0), charity);
    }

    function test_donate_with_permit() public {
        address d2 = vm.addr(0xD2);
        usdc.mint(d2, 50e6);
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
                d2, address(claims), 50e6, usdc.nonces(d2), deadline
            )
        );
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0xD2, keccak256(abi.encodePacked("\x19\x01", usdc.DOMAIN_SEPARATOR(), structHash)));
        vm.prank(d2);
        uint256 id = claims.donateWithPermit(charity, 50e6, bytes32("p"), deadline, v, r, s);
        assertEq(usdc.balanceOf(address(claims)), 50e6);
        (address gDonor,,,, address gCharity, uint96 amount) = claims.gifts(id);
        assertEq(gDonor, d2);
        assertEq(gCharity, charity);
        assertEq(amount, 50e6);
    }

    // ---- discount for charities with 1M C4C locked

    function _lock(uint256 amount, uint256 duration) internal {
        c4c.mint(charity, amount);
        vm.startPrank(charity);
        c4c.approve(address(lockC), amount);
        lockC.lock(amount, duration);
        vm.stopPrank();
    }

    function test_one_million_locked_pays_two_percent() public {
        uint256 a = _give(1_000e6);
        _lock(1_000_000e18, 30 days);
        assertTrue(claims.hasDiscount(charity));
        (uint256 q, uint256 qf) = claims.quoteClaim(charity, _ids(a));
        assertEq(qf, 20e6);
        assertEq(q, 980e6);
        vm.prank(charity);
        (uint256 toCharity, uint256 fee) = claims.claim(_ids(a), charity);
        assertEq(fee, 20e6);
        assertEq(toCharity, 980e6);
        assertEq(usdc.balanceOf(treasury), 20e6);
    }

    function test_just_under_a_million_pays_full_fee() public {
        uint256 a = _give(1_000e6);
        _lock(1_000_000e18 - 1, 30 days);
        assertFalse(claims.hasDiscount(charity));
        vm.prank(charity);
        (, uint256 fee) = claims.claim(_ids(a), charity);
        assertEq(fee, 25e6);
    }

    function test_holding_without_locking_gets_no_discount() public {
        c4c.mint(charity, 5_000_000e18);
        assertFalse(claims.hasDiscount(charity));
    }

    function test_expired_lock_gets_no_discount() public {
        uint256 a = _give(1_000e6);
        _lock(2_000_000e18, 30 days);
        vm.warp(block.timestamp + 30 days);
        assertFalse(claims.hasDiscount(charity));
        vm.prank(charity);
        (, uint256 fee) = claims.claim(_ids(a), charity);
        assertEq(fee, 25e6);
    }

    function test_discount_never_raises_a_gifts_fee() public {
        vm.prank(safe);
        claims.setFeeBps(100);
        uint256 a = _give(1_000e6);
        _lock(1_000_000e18, 30 days);
        vm.prank(charity);
        (, uint256 fee) = claims.claim(_ids(a), charity);
        assertEq(fee, 10e6); // the gift's own 1%, not the 2% discount rate
    }

    function test_no_lock_contract_means_no_discount() public {
        CharityClaims plain = new CharityClaims(usdc, IC4CLockView(address(0)), safe, treasury, 250, 200, 1_000_000e18, list);
        assertFalse(plain.hasDiscount(charity));
    }

    function test_admin_sets_discount() public {
        vm.prank(safe);
        claims.setDiscount(150, 500_000e18);
        _lock(500_000e18, 30 days);
        uint256 a = _give(1_000e6);
        vm.prank(charity);
        (, uint256 fee) = claims.claim(_ids(a), charity);
        assertEq(fee, 15e6);
        vm.expectRevert(abi.encodeWithSelector(CharityClaims.FeeTooHigh.selector, 501));
        vm.prank(safe);
        claims.setDiscount(501, 0);
    }

    // ---- signed claims: the charity signs, anyone pays the gas

    function _sign(uint256 key, address who, uint256[] memory ids, address to, uint256 deadline) internal view returns (bytes memory) {
        bytes32 d = claims.claimDigest(who, ids, to, claims.nonces(who), deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, d);
        return abi.encodePacked(r, s, v);
    }

    function test_signed_claim_submitted_by_anyone() public {
        uint256 a = _give(100e6);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(charityKey, charity, _ids(a), charity, deadline);
        vm.prank(other); // the platform's keeper, paying gas
        claims.claimWithSig(charity, _ids(a), charity, deadline, sig);
        assertEq(usdc.balanceOf(charity), 97.5e6);
        assertEq(usdc.balanceOf(other), 0);
        assertEq(claims.nonces(charity), 1);
    }

    function test_signed_claim_cant_be_redirected_or_replayed() public {
        uint256 a = _give(100e6);
        uint256 b = _give(100e6);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(charityKey, charity, _ids(a), charity, deadline);
        vm.expectRevert(CharityClaims.BadSignature.selector);
        claims.claimWithSig(charity, _ids(a), other, deadline, sig); // another destination
        vm.expectRevert(CharityClaims.BadSignature.selector);
        claims.claimWithSig(charity, _ids(b), charity, deadline, sig); // other gifts
        claims.claimWithSig(charity, _ids(a), charity, deadline, sig);
        vm.expectRevert(CharityClaims.BadSignature.selector);
        claims.claimWithSig(charity, _ids(a), charity, deadline, sig); // replay (nonce moved)
    }

    function test_signed_claim_by_someone_else_fails() public {
        uint256 a = _give(100e6);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(0xBAD, charity, _ids(a), other, deadline);
        vm.expectRevert(CharityClaims.BadSignature.selector);
        claims.claimWithSig(charity, _ids(a), other, deadline, sig);
    }

    function test_signed_claim_expires() public {
        uint256 a = _give(100e6);
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(charityKey, charity, _ids(a), charity, deadline);
        vm.warp(deadline + 1);
        vm.expectRevert(CharityClaims.Expired.selector);
        claims.claimWithSig(charity, _ids(a), charity, deadline, sig);
    }

    function test_signed_claim_from_7702_delegated_wallet() public {
        uint256 a = _give(100e6);
        vm.etch(charity, abi.encodePacked(hex"ef0100", address(0x1234))); // a delegated EOA has code
        uint256 deadline = block.timestamp + 1 hours;
        bytes memory sig = _sign(charityKey, charity, _ids(a), charity, deadline);
        claims.claimWithSig(charity, _ids(a), charity, deadline, sig);
        assertEq(usdc.balanceOf(charity), 97.5e6);
    }

    function test_signed_claim_from_contract_wallet() public {
        ClaimsSmartWallet w = new ClaimsSmartWallet(vm.addr(0x5A));
        vm.prank(donor);
        uint256 a = claims.donate(address(w), 100e6, bytes32(0));
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 d = claims.claimDigest(address(w), _ids(a), other, 0, deadline);
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(0x5A, d);
        claims.claimWithSig(address(w), _ids(a), other, deadline, abi.encode(r, s, v));
        assertEq(usdc.balanceOf(other), 97.5e6);
    }

    function testFuzz_claim_math(uint96 amount, uint16 bps) public {
        bps = uint16(bound(bps, 0, 500));
        amount = uint96(bound(amount, 1, 1_000e6));
        vm.prank(safe);
        claims.setFeeBps(bps);
        uint256 a = _give(amount);
        vm.prank(charity);
        (uint256 toCharity, uint256 fee) = claims.claim(_ids(a), charity);
        assertEq(toCharity + fee, amount);
        assertEq(fee, (uint256(amount) * bps) / 10_000);
    }
}
