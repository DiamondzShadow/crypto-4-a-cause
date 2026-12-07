// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Burnable} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Burnable.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";

/// @title Crypto 4 A Cause Fund (C4C) on Arbitrum
/// @notice Replaces the Polygon C4C (0x8Fd0195469b51a935dC3C48617ced6B400E38C9C), whose admin and minter
///         roles were given up and whose largest balance sits in a Safe that can no longer sign.
///         Same name, symbol, decimals and features as the old token (burn, permit, votes).
///
///         Supply only comes into existence through an address holding MINTER_ROLE, and never beyond
///         CAP, which equals the old token's supply. At deployment the only minter is the migration
///         contract, which mints 1:1 against a snapshot of the old token. The admin is a Safe.
contract C4C is ERC20, ERC20Burnable, ERC20Permit, ERC20Votes, AccessControl {
    bytes32 public constant MINTER_ROLE = keccak256("MINTER_ROLE");

    /// @notice Most C4C that can ever exist: the old token's 10 billion.
    uint256 public constant CAP = 10_000_000_000e18;

    error ZeroAddress();
    error CapExceeded(uint256 supplyAfterMint, uint256 cap);

    constructor(address admin, address minter) ERC20("Crypto 4 A Cause Fund", "C4C") ERC20Permit("Crypto 4 A Cause Fund") {
        if (admin == address(0) || minter == address(0)) revert ZeroAddress();
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _grantRole(MINTER_ROLE, minter);
    }

    function mint(address to, uint256 amount) external onlyRole(MINTER_ROLE) {
        _mint(to, amount);
    }

    /// @dev Votes are checkpointed by timestamp: block numbers on Arbitrum do not track time the
    ///      way governance periods assume.
    function clock() public view override returns (uint48) {
        return uint48(block.timestamp);
    }

    // solhint-disable-next-line func-name-mixedcase
    function CLOCK_MODE() public pure override returns (string memory) {
        return "mode=timestamp";
    }

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
        if (from == address(0) && totalSupply() > CAP) revert CapExceeded(totalSupply(), CAP);
    }

    function nonces(address owner) public view override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }
}
