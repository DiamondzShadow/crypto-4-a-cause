// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Base64} from "@openzeppelin/contracts/utils/Base64.sol";
import {IAccessControl} from "@openzeppelin/contracts/access/IAccessControl.sol";
import {C4CFounderPass} from "../src/C4CFounderPass.sol";

contract C4CFounderPassTest is Test {
    C4CFounderPass pass;
    address safe = makeAddr("safe");
    address alice = makeAddr("alice");

    function setUp() public {
        address[] memory to = new address[](3);
        uint8[] memory tiers = new uint8[](3);
        (to[0], tiers[0]) = (alice, 0);
        (to[1], tiers[1]) = (safe, 1);
        (to[2], tiers[2]) = (safe, 2);
        pass = new C4CFounderPass(safe, "https://crypto4ac.com/founders/", to, tiers);
    }

    function test_everything_minted_at_deploy() public view {
        assertEq(pass.totalSupply(), 3);
        assertEq(pass.ownerOf(1), alice);
        assertEq(pass.balanceOf(safe), 2);
        assertEq(pass.tierName(2), "Crypto Val");
    }

    function test_metadata_is_on_chain() public view {
        string memory uri = pass.tokenURI(1);
        assertEq(_prefix(uri, 29), "data:application/json;base64,");
        string memory json =
            '{"name":"C4C Founder Pass #1","description":"A founding member of Crypto 4 a Cause. Issued for the Lions Mane edition of the 2023 collections. Holders get founder standing on crypto4ac.com.","image":"https://crypto4ac.com/founders/lions-mane.png","external_url":"https://crypto4ac.com/founders","attributes":[{"trait_type":"Tier","value":"Lions Mane"}]}';
        assertEq(uri, string.concat("data:application/json;base64,", Base64.encode(bytes(json))));
    }

    function test_only_admin_moves_images() public {
        bytes32 role = pass.DEFAULT_ADMIN_ROLE();
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IAccessControl.AccessControlUnauthorizedAccount.selector, alice, role));
        pass.setImageBase("ipfs://x/");
        vm.prank(safe);
        pass.setImageBase("ipfs://x/");
        assertEq(pass.imageBase(), "ipfs://x/");
    }

    function test_passes_are_transferable() public {
        vm.prank(alice);
        pass.transferFrom(alice, address(0xB0B), 1);
        assertEq(pass.ownerOf(1), address(0xB0B));
    }

    function test_rejects_bad_input() public {
        address[] memory to = new address[](1);
        uint8[] memory tiers = new uint8[](2);
        vm.expectRevert(C4CFounderPass.LengthMismatch.selector);
        new C4CFounderPass(safe, "", to, tiers);
        tiers = new uint8[](1);
        tiers[0] = 4;
        to[0] = alice;
        vm.expectRevert(abi.encodeWithSelector(C4CFounderPass.UnknownTier.selector, 4));
        new C4CFounderPass(safe, "", to, tiers);
    }

    function _prefix(string memory s, uint256 n) private pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(n);
        for (uint256 i; i < n; ++i) out[i] = b[i];
        return string(out);
    }
}
