// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {CauseIPNFT} from "../src/CauseIPNFT.sol";

contract CauseIPNFTTest is Test {
    CauseIPNFT nft;

    address admin = makeAddr("admin");
    address keeper = makeAddr("keeper");
    address charity = makeAddr("charity");
    address other = makeAddr("other");

    bytes32 constant CAUSE_REF = keccak256("save-the-reefs");

    function setUp() public {
        nft = new CauseIPNFT(admin);
        vm.startPrank(admin);
        nft.grantRole(nft.KEEPER_ROLE(), keeper);
        vm.stopPrank();
    }

    function _register() internal returns (uint256 id) {
        vm.prank(keeper);
        id = nft.registerCause(charity, CAUSE_REF, "ipfs://meta");
    }

    function test_RegisterCause_mints() public {
        uint256 id = _register();
        assertEq(id, 1);
        assertEq(nft.ownerOf(id), charity);
        assertEq(nft.tokenOfCause(CAUSE_REF), id);
        assertEq(nft.causeRefOf(id), CAUSE_REF);
        assertEq(nft.totalMinted(), 1);
    }

    function test_RegisterCause_keeperOnly() public {
        vm.expectRevert();
        nft.registerCause(charity, CAUSE_REF, "ipfs://meta");
    }

    function test_RegisterCause_rejectsDuplicate() public {
        _register();
        vm.prank(keeper);
        vm.expectRevert(abi.encodeWithSelector(CauseIPNFT.CauseExists.selector, CAUSE_REF));
        nft.registerCause(other, CAUSE_REF, "ipfs://meta2");
    }

    function test_LinkStoryIp_setsPointers() public {
        uint256 id = _register();
        vm.prank(keeper);
        nft.linkStoryIp(id, address(0x1), 42, address(0x2), address(0x3));
        (address ipId, uint256 terms, address vault, address rt,, bool linked) = nft.storyIP(id);
        assertEq(ipId, address(0x1));
        assertEq(terms, 42);
        assertEq(vault, address(0x2));
        assertEq(rt, address(0x3));
        assertTrue(linked);

        vm.prank(keeper);
        nft.linkBackerShare(id, address(0x4));
        (,,,, address backerShare,) = nft.storyIP(id);
        assertEq(backerShare, address(0x4));
    }

    function test_LinkStoryIp_rejectsZeroAddress() public {
        uint256 id = _register();
        vm.prank(keeper);
        vm.expectRevert(CauseIPNFT.ZeroAddress.selector);
        nft.linkStoryIp(id, address(0), 1, address(0x2), address(0x3));
    }

    function test_LinkBackerShare_rejectsZeroAddress() public {
        uint256 id = _register();
        vm.prank(keeper);
        vm.expectRevert(CauseIPNFT.ZeroAddress.selector);
        nft.linkBackerShare(id, address(0));
    }

    function test_Soulbound_blocksTransfer() public {
        uint256 id = _register();
        vm.prank(charity);
        vm.expectRevert(abi.encodeWithSelector(CauseIPNFT.Soulbound.selector, id));
        nft.transferFrom(charity, other, id);
    }

    function test_SetTransferable_allowsCustodyMove() public {
        uint256 id = _register();
        vm.prank(admin);
        nft.setTransferable(id, true);
        vm.prank(charity);
        nft.transferFrom(charity, other, id);
        assertEq(nft.ownerOf(id), other);
    }

    function test_SetTransferable_adminOnly() public {
        uint256 id = _register();
        vm.prank(keeper);
        vm.expectRevert();
        nft.setTransferable(id, true);
    }

    function test_TokenURI_renders() public {
        uint256 id = _register();
        string memory uri = nft.tokenURI(id);
        assertGt(bytes(uri).length, 0);
        // base64 data-URI prefix
        assertEq(_slice(uri, 0, 29), "data:application/json;base64,");
    }

    function _slice(string memory s, uint256 start, uint256 len) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(len);
        for (uint256 i = 0; i < len; i++) {
            out[i] = b[start + i];
        }
        return string(out);
    }
}
