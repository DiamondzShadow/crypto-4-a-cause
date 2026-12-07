# C4C on Chainlink CCIP 2.0

C4C moves between **Arbitrum One** (home), **Base**, **Robinhood Chain** and **BOB** as one token: it is burned on the chain it leaves and minted on the chain it arrives at, so total supply never grows from bridging. Live since December 4, 2026.

| Chain | Contract | Address | Owner / CCIP admin |
|---|---|---|---|
| Arbitrum One | C4C token (existing) | `0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D` | Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` |
| Arbitrum One | BurnMintTokenPool 2.0 | `0x51BB2E6FaF394DFD110300CcC4c0A94A2d5325db` | Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` |
| Base | C4C (CrossChainPoolToken 2.0, token and pool in one) | `0x9b4088871e767095E2188d05907a5E1318c27af7` | Safe `0xf0e09Bc074e36086f40787F8A02F1895F429342A` |
| Robinhood Chain | C4C (CrossChainPoolToken 2.0) | `0xaFa6dbd09d1f005fD23016cE4A5521C3A87a4554` | Safe `0x6A9edB61177cD3fEc4D7Ff4FA096527C6f168f35` |
| BOB (60808) | C4C (CrossChainPoolToken 2.0) | `0xe3F850FEa1cA73442EA618AaD0dc2cfc5d35fe21` | Safe `0x928Fc841fC50568D5Dd233A9855014aD2187Ce83` |

Lanes: Arbitrum, Base and Robinhood Chain all connect to each other; BOB connects to Arbitrum and Base (CCIP has no BOB-Robinhood lane). BOB added December 4, 2026 with `add-bob.sh`.

All three are Chainlink's audited contracts, compiled unchanged from `@chainlink/contracts-ccip@2.0.0` and verified on Sourcify (exact match). Base and Robinhood C4C: 18 decimals, maximum 10 billion, no pre-mint; supply exists only from transfers in.

## Settings (each lane, both directions)

- **Rate limits:** 100,000,000 C4C bucket, refilling about 100M per day, in and out.
- **Arrival gas budget** (`destGasOverhead`, set by our pools): 250,000 for arrivals on Arbitrum, 130,000 for Base, Robinhood and BOB (BOB measured 78,809). Measured worst cases on forks: Arbitrum 173,090 (first arrival into a wallet that has delegated its votes; C4C is a voting token), Base 78,809, Robinhood 74,328. CCIP 2.0 pools set this themselves; the old fixed 90,000 limit would have failed every arrival on Arbitrum.
- **No token fee** from us; senders pay only Chainlink's message fee (about 0.00017–0.00019 ETH per transfer, quoted December 4, 2026).

## Files

- `add-bob.sh`: adds BOB the same way (plan by default, `--execute` to run, resumable).
- `deploy.sh`: prints the plan; `--execute` deploys and configures. Resumable: each step checks the chain first. Record: `deployments/mainnet.json`.
- `test/C4CForkRehearsal.t.sol`: forks the three live chains, wires everything as on mainnet and measures arrival gas.

```
npm install && forge build
ARB_RPC=... BASE_RPC=... RH_RPC=... forge test --match-contract C4CForkRehearsal -vv
```

New C4C on Arbitrum has no supply until the migration claim opens, so the first real transfer happens after holders claim.
