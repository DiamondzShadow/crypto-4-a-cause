// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {C4C} from "./C4C.sol";
import {C4CMigration} from "./C4CMigration.sol";

/// @notice Deploys the new C4C and its migration contract in one transaction.
///
///         The token must name its minter (the migration contract) at construction, before that
///         contract exists. Doing both creations from here makes the pair atomic: the migration's
///         address depends only on this contract's own creation count, so no other transaction from
///         the deploying account can land in between and leave the token with the wrong minter.
contract C4CDeployer {
    C4C public immutable token;
    C4CMigration public immutable migration;

    error AddressMismatch();

    constructor(address admin) {
        // A new contract's nonce starts at 1: the token is its first creation, the migration its second.
        address predicted = address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xd6), bytes1(0x94), address(this), bytes1(0x02))))));
        token = new C4C(admin, predicted);
        migration = new C4CMigration(address(token), admin);
        if (address(migration) != predicted) revert AddressMismatch();
    }
}
