// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {BurnMintTokenPool} from "@chainlink/contracts-ccip/contracts/pools/BurnMintTokenPool.sol";
import {CrossChainPoolToken} from "@chainlink/contracts-ccip/contracts/pools/CrossChainPoolToken.sol";
import {TokenPool} from "@chainlink/contracts-ccip/contracts/pools/TokenPool.sol";
import {BaseERC20} from "@chainlink/contracts-ccip/contracts/tokens/BaseERC20.sol";
import {IBurnMintERC20} from "@chainlink/contracts-ccip/contracts/interfaces/IBurnMintERC20.sol";
import {Pool} from "@chainlink/contracts-ccip/contracts/libraries/Pool.sol";
import {RateLimiter} from "@chainlink/contracts-ccip/contracts/libraries/RateLimiter.sol";
import {IPoolV2} from "@chainlink/contracts-ccip/contracts/interfaces/IPoolV2.sol";

interface IC4C {
  function MINTER_ROLE() external view returns (bytes32);
  function grantRole(bytes32, address) external;
  function delegate(address) external;
  function balanceOf(address) external view returns (uint256);
  function totalSupply() external view returns (uint256);
}
interface IRegistryModule { function registerAccessControlDefaultAdmin(address token) external; }
interface ITAR {
  function acceptAdminRole(address token) external;
  function setPool(address token, address pool) external;
  function getPool(address token) external view returns (address);
}

/// Rehearses the C4C CCIP setup on forks of the live chains and measures arrival gas.
contract C4CForkRehearsal is Test {
  // Arbitrum One
  address constant C4C = 0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D;
  address constant ARB_SAFE = 0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363;
  address constant ARB_ROUTER = 0x141fa059441E0ca23ce184B6A78bafD2A517DdE8;
  address constant ARB_RMN = 0xC311a21e6fEf769344EB1515588B9d535662a145;
  address constant ARB_TAR = 0x39AE1032cF4B334a1Ed41cdD0833bdD7c7E7751E;
  address constant ARB_REG = 0x1f1df9f7fc939E71819F766978d8F900B816761b;
  address constant ARB_OFFRAMP = 0xD4ad79ed3372460F1e63Feb8fC41C3b757198C6e;
  // Base
  address constant BASE_SAFE = 0xf0e09Bc074e36086f40787F8A02F1895F429342A;
  address constant BASE_ROUTER = 0x881e3A65B4d4a04dD529061dd0071cf975F58bCD;
  address constant BASE_RMN = 0xC842c69d54F83170C42C4d556B4F6B2ca53Dd3E8;
  address constant BASE_OFFRAMP = 0x16E577f1724AE2598F9b43a52C19E6f67eE13808;
  // Robinhood Chain
  address constant RH_ROUTER = 0x06fC836cf9839B1cd891C440A0a45242DA6Ae1c9;
  address constant RH_RMN = 0xe8464c353210Cc398A45dB2454FBc5BCd25fFf20;
  address constant RH_OFFRAMP = 0x5060De90b723a7Eb705742Ff1a22a908b1D8b626;

  uint64 constant ARB_SEL = 4949039107694359620;
  uint64 constant BASE_SEL = 15971525489660198786;
  uint64 constant RH_SEL = 6180753054346818345;

  // Stand-in remote addresses for the Arbitrum-side measurement (real ones come from the deploy).
  address constant REMOTE_BASE = address(0xBA5E);
  address constant REMOTE_RH = address(0x4663);

  function _rl() internal pure returns (RateLimiter.Config memory) {
    return RateLimiter.Config({isEnabled: true, capacity: 100_000_000e18, rate: 1_157e18}); // 100M C4C, refills ~100M/day
  }

  function _chain(uint64 sel, address remotePool, address remoteToken) internal pure returns (TokenPool.ChainUpdate memory u) {
    bytes[] memory pools = new bytes[](1);
    pools[0] = abi.encode(remotePool);
    u = TokenPool.ChainUpdate({remoteChainSelector: sel, remotePoolAddresses: pools, remoteTokenAddress: abi.encode(remoteToken),
      outboundRateLimiterConfig: _rl(), inboundRateLimiterConfig: _rl()});
  }

  function _in(uint64 src, address receiver, uint256 amt, address localToken, address srcPool) internal pure returns (Pool.ReleaseOrMintInV1 memory) {
    return Pool.ReleaseOrMintInV1({originalSender: abi.encode(receiver), remoteChainSelector: src, receiver: receiver,
      sourceDenominatedAmount: amt, localToken: localToken, sourcePoolAddress: abi.encode(srcPool),
      sourcePoolData: abi.encode(uint8(18)), offchainTokenData: ""});
  }

  function _gas(address pool, address offRamp, Pool.ReleaseOrMintInV1 memory i) internal returns (uint256 used) {
    vm.prank(offRamp);
    uint256 g = gasleft();
    IPoolV2(pool).releaseOrMint(i, bytes4(0));
    used = g - gasleft();
  }

  /// Arbitrum: pool for the existing C4C, registration through the Safe, arrival gas for both kinds of wallet.
  function test_arbitrum() public {
    vm.createSelectFork(vm.envString("ARB_RPC"));
    BurnMintTokenPool pool = new BurnMintTokenPool(IBurnMintERC20(C4C), 18, address(0), ARB_RMN, ARB_ROUTER);
    TokenPool.ChainUpdate[] memory ups = new TokenPool.ChainUpdate[](2);
    ups[0] = _chain(BASE_SEL, REMOTE_BASE, REMOTE_BASE);
    ups[1] = _chain(RH_SEL, REMOTE_RH, REMOTE_RH);
    pool.applyChainUpdates(new uint64[](0), ups);

    vm.startPrank(ARB_SAFE);
    IC4C(C4C).grantRole(IC4C(C4C).MINTER_ROLE(), address(pool));
    IRegistryModule(ARB_REG).registerAccessControlDefaultAdmin(C4C);
    ITAR(ARB_TAR).acceptAdminRole(C4C);
    ITAR(ARB_TAR).setPool(C4C, address(pool));
    vm.stopPrank();
    assertEq(ITAR(ARB_TAR).getPool(C4C), address(pool), "registered");

    address plain = makeAddr("plain");
    address delegated = makeAddr("delegated");
    vm.prank(delegated);
    IC4C(C4C).delegate(delegated);

    // Each case from the same cold state (worst case = first arrival of the block, nothing warm).
    uint256 snap = vm.snapshotState();
    uint256 gPlain = _gas(address(pool), ARB_OFFRAMP, _in(BASE_SEL, plain, 1_000e18, C4C, REMOTE_BASE));
    vm.revertToState(snap);
    uint256 gDelegCold = _gas(address(pool), ARB_OFFRAMP, _in(BASE_SEL, delegated, 1_000e18, C4C, REMOTE_BASE));
    console2.log("ARB arrival gas, delegated, cold    ", gDelegCold);
    vm.revertToState(snap);
    uint256 gDeleg = _gas(address(pool), ARB_OFFRAMP, _in(BASE_SEL, delegated, 1_000e18, C4C, REMOTE_BASE));
    uint256 gDeleg2 = _gas(address(pool), ARB_OFFRAMP, _in(RH_SEL, delegated, 5e18, C4C, REMOTE_RH));
    console2.log("ARB arrival gas, plain wallet       ", gPlain);
    console2.log("ARB arrival gas, delegated wallet   ", gDeleg);
    console2.log("ARB arrival gas, delegated (2nd)    ", gDeleg2);
    assertEq(IC4C(C4C).balanceOf(delegated), 1_005e18);
    gDelegCold; gPlain;

    // Outbound: a holder sends through the router path; the pool burns what it receives.
    deal(C4C, address(pool), 10e18, true);
    Pool.LockOrBurnInV1 memory out = Pool.LockOrBurnInV1({receiver: abi.encode(plain), remoteChainSelector: BASE_SEL,
      originalSender: plain, amount: 10e18, localToken: C4C});
    address onRamp = 0x7B73923E101950eFe098C2Eca74C8320b2813f48; // Arbitrum 2.0 onramp (both lanes)
    uint256 supplyBefore = IC4C(C4C).totalSupply();
    vm.prank(onRamp);
    IPoolV2(address(pool)).lockOrBurn(out, bytes4(0), "");
    assertEq(IC4C(C4C).totalSupply(), supplyBefore - 10e18, "burned on send");
  }

  function _remote(string memory rpcVar, address router, address rmn, address offRamp, address admin) internal {
    vm.createSelectFork(vm.envString(rpcVar));
    CrossChainPoolToken t = new CrossChainPoolToken(
      BaseERC20.ConstructorParams({name: "Crypto 4 A Cause Fund", symbol: "C4C", maxSupply: 10_000_000_000e18, preMint: 0,
        preMintRecipient: address(0), decimals: 18, ccipAdmin: admin}),
      address(0), rmn, router);
    TokenPool.ChainUpdate[] memory ups = new TokenPool.ChainUpdate[](1);
    address arbPool = address(0xA4B1);
    ups[0] = _chain(ARB_SEL, arbPool, C4C);
    t.applyChainUpdates(new uint64[](0), ups);
    address who = makeAddr("holder");
    uint256 g = _gas(address(t), offRamp, _in(ARB_SEL, who, 1_000e18, address(t), arbPool));
    console2.log(rpcVar, "arrival gas", g);
    assertEq(t.balanceOf(who), 1_000e18);
    assertEq(t.getCCIPAdmin(), admin);
  }

  function test_base() public { _remote("BASE_RPC", BASE_ROUTER, BASE_RMN, BASE_OFFRAMP, BASE_SAFE); }
  function test_bob() public { _remote("BOB_RPC", 0x827716e74F769AB7b6bb374A29235d9c2156932C, 0xe4D8E0A02C61f6DDe95255E702fe1237428673D8, 0x8d8Aab1Ef7047C1bBc6D17202CB39EcA43263CFC, 0x928Fc841fC50568D5Dd233A9855014aD2187Ce83); }
  function test_rh() public { _remote("RH_RPC", RH_ROUTER, RH_RMN, RH_OFFRAMP, address(0x6A9edB61177cD3fEc4D7Ff4FA096527C6f168f35)); }
}
