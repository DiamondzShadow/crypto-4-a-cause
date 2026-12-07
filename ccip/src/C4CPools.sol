// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

// Chainlink's audited CCIP 2.0 contracts, compiled here unchanged:
// - BurnMintTokenPool: the pool for the existing C4C on Arbitrum (burns on send, mints on arrival).
// - CrossChainPoolToken: C4C on Base and Robinhood Chain, token and pool in one contract.
import {BurnMintTokenPool} from "@chainlink/contracts-ccip/contracts/pools/BurnMintTokenPool.sol";
import {CrossChainPoolToken} from "@chainlink/contracts-ccip/contracts/pools/CrossChainPoolToken.sol";
