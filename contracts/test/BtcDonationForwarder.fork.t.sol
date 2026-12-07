// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {BtcDonationRouter} from "../src/BtcDonationForwarder.sol";
import {ISanctionsList} from "../src/DonationRouter.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

/// Base mainnet fork: real USDC and cbBTC, real Chainalysis oracle. Skipped unless BASE_RPC is set.
contract BtcDonationForwarderForkTest is Test {
    address constant USDC = 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913;
    address constant CBBTC = 0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf;
    address constant ORACLE = 0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B;
    address constant BASE_SAFE = 0xf0e09Bc074e36086f40787F8A02F1895F429342A;

    function test_fork_realUsdcAndCbBtc() public {
        string memory rpc = vm.envOr("BASE_RPC", string(""));
        if (bytes(rpc).length == 0) return;
        vm.createSelectFork(rpc);
        address[] memory toks = new address[](2);
        toks[0] = USDC;
        toks[1] = CBBTC;
        BtcDonationRouter r = new BtcDonationRouter(BASE_SAFE, BASE_SAFE, 250, ISanctionsList(ORACLE), toks);
        address charity = makeAddr("charity");
        vm.prank(BASE_SAFE);
        r.setCharity(charity, true);
        address fwd = r.forwarderFor(charity);
        deal(USDC, fwd, 1_000e6);
        deal(CBBTC, fwd, 1e7);
        uint256 safeBefore = IERC20(USDC).balanceOf(BASE_SAFE);
        r.flush(charity, USDC);
        r.flush(charity, CBBTC);
        assertEq(IERC20(USDC).balanceOf(charity), 975e6);
        assertEq(IERC20(USDC).balanceOf(BASE_SAFE) - safeBefore, 25e6);
        assertEq(IERC20(CBBTC).balanceOf(charity), 9_750_000);
    }
}
