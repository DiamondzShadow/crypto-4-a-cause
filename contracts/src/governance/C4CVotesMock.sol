// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {ERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Permit.sol";
import {ERC20Votes} from "@openzeppelin/contracts/token/ERC20/extensions/ERC20Votes.sol";
import {Nonces} from "@openzeppelin/contracts/utils/Nonces.sol";

/// @title C4CVotesMock
/// @notice TESTNET-ONLY stand-in for the C4C governance token on Amoy. The real C4C is a
///         fixed-supply ERC20Votes token on Polygon mainnet (0x8Fd0…E38C9C); this mock lets us
///         mint voting stake to test wallets and exercise the GrantGovernor end-to-end.
/// @dev    Do NOT deploy to mainnet. Same ERC20Votes surface (delegate/getVotes) as real C4C.
contract C4CVotesMock is ERC20, ERC20Permit, ERC20Votes {
    constructor() ERC20("C4C Votes (test)", "tC4C") ERC20Permit("C4C Votes (test)") {}

    /// @notice Open mint for testnet distribution of voting stake.
    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    // --- required multiple-inheritance overrides ---

    function _update(address from, address to, uint256 value) internal override(ERC20, ERC20Votes) {
        super._update(from, to, value);
    }

    function nonces(address owner) public view override(ERC20Permit, Nonces) returns (uint256) {
        return super.nonces(owner);
    }
}
