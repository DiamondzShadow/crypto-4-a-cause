// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console2} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC4626} from "@openzeppelin/contracts/interfaces/IERC4626.sol";
import {StrategicReserve} from "../src/StrategicReserve.sol";
import {ERC4626YieldAdapter} from "../src/adapters/ERC4626YieldAdapter.sol";
import {IYieldSink} from "../src/interfaces/IYieldSink.sol";

/// @notice Deploy the Cause-Endowment Strategic Reserve on Polygon and wire it to the chosen
///         Morpho yield vault.
///
///         Vault = **Compound USDC** MetaMorpho vault on Polygon, curated by Gauntlet:
///           0x781FB7F6d845E3bE129289833b04d43Aa8558c42  (asset = native USDC, 6-dec;
///           verified on-chain 2026-06-30: name "Compound USDC", ~$1M TVL, 10% perf fee).
///         The reserve's `asset` MUST equal the vault's `asset()` (native USDC).
///
///         Flow: deploy reserve (admin = deployer for setup) → deploy ERC4626YieldAdapter owned
///         by the reserve (so addSink's owner()==reserve check passes) → addSink → grant
///         KEEPER_ROLE to the keeper → hand DEFAULT_ADMIN to the Safe and renounce the deployer's.
///
///         ⚠️ Counsel-gated. Morpho per-market concentration (the "45%" guard in the design doc)
///         and the vault oracle should be reviewed before depositing meaningful corpus; the
///         IYieldSink abstraction lets us split across / swap vaults without touching the reserve.
///
///         forge script script/DeployEndowmentPolygon.s.sol --rpc-url polygon --broadcast
contract DeployEndowmentPolygon is Script {
    // Polygon mainnet (137)
    IERC20 constant USDC = IERC20(0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359); // native USDC, 6-dec
    IERC4626 constant MORPHO_VAULT = IERC4626(0x781FB7F6d845E3bE129289833b04d43Aa8558c42); // Compound USDC (Gauntlet)
    address constant SAFE = 0xdF46A5083C01C82b2e70fF97E9cf27fC80000851; // admin / custody (1-of-1)
    address constant KEEPER = 0x1D941A735cD187dC8d60e266D8C9858AF15d3F56; // cause_endowment keeper

    function run() external {
        require(block.chainid == 137, "wrong chain (expected Polygon 137)");
        require(MORPHO_VAULT.asset() == address(USDC), "vault asset != USDC");
        // Derive the deployer from the broadcast key so admin == the actual tx sender
        // (msg.sender before startBroadcast is NOT the broadcaster — addSink/renounce would revert).
        uint256 pk = vm.envUint("DEPLOYER_KEY");
        address deployer = vm.addr(pk);

        vm.startBroadcast(pk);

        // 1. Reserve with the deployer as temporary admin so we can configure it in one tx batch.
        StrategicReserve reserve = new StrategicReserve(USDC, deployer);

        // 2. Adapter owned by the reserve (required by addSink's reserve-owned check).
        ERC4626YieldAdapter adapter = new ERC4626YieldAdapter(MORPHO_VAULT, address(reserve));

        // 3. Register the Morpho vault as a yield sink.
        reserve.addSink(IYieldSink(address(adapter)));

        // 4. Operational roles.
        reserve.grantRole(reserve.KEEPER_ROLE(), KEEPER);
        reserve.grantRole(reserve.DISTRIBUTOR_ROLE(), SAFE); // epoch yield distribution (governance/Safe)

        // 5. Hand control to the Safe, drop the deployer's admin.
        reserve.grantRole(reserve.DEFAULT_ADMIN_ROLE(), SAFE);
        reserve.renounceRole(reserve.DEFAULT_ADMIN_ROLE(), deployer);

        vm.stopBroadcast();

        console2.log("StrategicReserve:", address(reserve));
        console2.log("ERC4626YieldAdapter (Compound USDC):", address(adapter));
        console2.log("admin (Safe):", SAFE, "keeper:", KEEPER);
    }
}
