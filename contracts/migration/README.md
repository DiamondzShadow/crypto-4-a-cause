# C4C migration: Polygon to Arbitrum

The Polygon C4C (`0x8Fd0195469b51a935dC3C48617ced6B400E38C9C`) has no admin and its largest balance is in a
Safe that can no longer sign. The new C4C lives on Arbitrum One and old holders claim it 1:1.

## Deployed on Arbitrum One (2026-12-03)

| Contract | Address |
|---|---|
| C4C token | `0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D` |
| C4CMigration | `0x7b754dB787A78e9C413004f45f70c295DC25EB3E` |
| C4CDeployer (one-time) | `0xa747193EB505eb4068BF295dA678775E84FD4a47` |
| Admin of both (Safe) | `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` |

Deployment transaction `0x4eecd4116bf8b8a832910a20669d85d133cd07be5024f4dac76d76195c7cb787`, block 529859310.
Sources verified on Sourcify (exact match). Supply is 0 and no allocation is set: claiming is closed.

- Cap 10,000,000,000 C4C (the old supply). Same name, symbol, decimals, burn, permit and votes as the old token.
- The only minter is the migration contract. The Safe is admin of both and can grant further minters.
- Tokens are minted when claimed; an allocation nobody claims never exists.

## Snapshot

`snapshot-polygon-98411706.json`: every old C4C balance at Polygon block 98411706, rebuilt from the token's
13,483 Transfer logs (`snapshot.py`) and checked against `totalSupply()` at that block. `classify.py` labels each
holder as a wallet or a contract. A wallet with an EIP-7702 delegation (23 bytes of code starting `0xef0100`) is
still a wallet.

## Allocation (draft, not set on-chain)

`build-allocation.mjs` builds the Merkle tree (`allocation-draft.json`). Policy from the owner: 1:1, leave out
the stuck Safe.

| Group | Holders | C4C |
|---|---|---|
| Wallets: claim for themselves | 120 | 3,329,801,634 |
| Other contracts: the Safe delivers to a recipient the holder names | 89 | 488,967,651 |
| Left out: stuck Safe | 1 | 4,485,613,771 |
| Left out: two DODO pools the stuck Safe controls | 2 | 1,695,616,944 |

To open claiming, the Safe calls `setAllocation(merkleRoot, totalAllocated)` and then `open()` on the migration
contract. `open()` fixes the allocation for good.

## Going multichain with Chainlink CCIP

Checked read-only on Arbitrum One (2026-12-03): the token can be registered as a cross-chain token.
- `RegistryModuleOwnerCustom 1.6.0` (`0x1f1df9f7fc939E71819F766978d8F900B816761b`): a simulated
  `registerAccessControlDefaultAdmin(token)` from the Safe succeeds, and from any other address reverts.
- `TokenAdminRegistry 1.5.0` (`0x39AE1032cF4B334a1Ed41cdD0833bdD7c7E7751E`): the token has no administrator or pool yet.
- A `BurnMintTokenPool` needs `mint(address,uint256)` and `burn(uint256)`; the token has both, and the Safe can
  grant the pool `MINTER_ROLE`.

## Owner decisions (2026-12-06)

- **Claiming stays closed until C4C has real use.** Opening the 1:1 claim before C4C flows through the
  platform (charity fee discounts, locks, gifts) would let holders cash out and sink the price. The Safe sets the
  allocation and calls `open()` only when the owner says so.
- **What is left out goes to the Arbitrum Safe.** The stuck Safe's 4,485,613,771 and the two DODO pools it
  controls (1,695,616,944) will be allocated to Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363`, so the claimable
  total matches the old 10B supply. The draft root above does not include this yet; rebuild it before setting
  the allocation.
- **Charity fee discount:** a charity with 1,000,000 C4C or more locked in C4CLock pays 2% instead of 2.5% when it
  claims donations.
