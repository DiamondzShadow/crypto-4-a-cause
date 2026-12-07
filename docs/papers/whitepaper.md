---
cover: .gitbook/assets/cover-whitepaper.png
coverY: 0
---

# Crypto 4 A Cause — Whitepaper

_Version 1.0 · December 4, 2026_

## 1. Summary

Crypto 4 A Cause (crypto4ac.com) is a donation platform and a community token. Charities are verified before they can receive anything. Donations move from a donor's wallet to the charity's verified wallet in a single transaction. C4C holders lock their tokens to vote on how community grants are split across vetted charities. An endowment lends its USDC and gives charities only the interest, keeping its principal intact.

This paper sets out each mechanism, the contracts behind it, who controls what, and where each part stands today. Every address is listed in section 10, with which contracts have their source code verified on Sourcify.

## 2. Operator

Crypto 4 A Cause Foundation operates crypto4ac.com. It is a for-profit company (a C corporation). It runs the website, the server that confirms donations, the charity review, and the admin Safes described in section 9. Charities issue their own donation acknowledgments; a donor's tax treatment depends on the receiving charity's status.

## 3. Charity verification

A charity is listed only after four checks, enforced by the platform's server:

1. **Application.** The charity's own representative signs up, gives its registration, address and mission, and accepts the Charity Listing Agreement (version 2026-12-03). The server records the version, time and IP address of the acceptance.
2. **Wallet control.** The payout wallet signs a one-time message. The server verifies the signature, so a charity can only point donations at a wallet it holds.
3. **Business verification.** Sumsub checks the organization's registration documents and the people who own and run it, and screens them against sanctions and watch lists. The platform keeps the result, not the documents.
4. **Review.** A reviewer approves the application. The server refuses an approval while either check 2 or check 3 is missing.

Verification confirms who a charity is and that it controls its wallet. How a charity uses its gifts remains its own responsibility.

## 4. Donations

### 4.1 Flow

A donor connects a wallet on crypto4ac.com and picks a charity and an amount.

* **USDC** goes through the `DonationRouter` contract on Polygon. In one transaction the router sends 97.5% to the charity's verified wallet and 2.5% to the Foundation's treasury Safe.
* **C4C** goes directly from the donor to the charity with no fee.
* **Bitcoin** is paid to a deposit address from any Bitcoin wallet or exchange. BOB Gateway converts it to USDC or cbBTC (Bitcoin on Base, backed 1:1 by Coinbase), whichever the charity has chosen, and delivers it to the charity's own donation address on Base. The platform's server then calls the `BtcDonationRouter` on Base, which sends 97.5% to the charity's verified wallet and 2.5% to the Foundation's Base Safe in one transaction. BOB Gateway's own conversion fee comes out before the split. If the conversion can't complete, the Bitcoin is refunded to the address the donor gave.

The Foundation never holds a donation. Network fees are paid by the donor. Blockchain transfers are final.

### 4.2 The fee

| Setting | Value |
|---|---|
| Current fee | 250 basis points (2.5%), read from the contract |
| Maximum the contract accepts | 500 basis points (5%) |
| Fee recipient | Treasury Safe `0x6052C6559eD5e5CbE74Ac0D42205Ad4A1CFBEd43` |
| Sanctions screening | Chainalysis oracle `0x40C57923924B5c5c5455c48D93317139ADDaC8fb`; listed wallets are refused |

The fee pays for running the platform: business verification of every charity, the servers, and confirming each donation on-chain. Any change to the fee is announced before it applies.

### 4.3 Confirmation and history

When a signed-in donor gives, the platform's server reads the router's `Donated` event from the chain and records the gift, usually within a minute. Donors see each gift with its charity, amount and transaction.

A Bitcoin donation has no wallet connection, so the site keeps three ways back to it: its own link, the browser that started it, and a lookup by the donor's refund address. Its progress is read from the Bitcoin network directly: waiting for payment, payment seen and converting, paying the charity, donated. A donation that receives no Bitcoin within 24 hours is closed.

## 5. The C4C token

### 5.1 Two generations

| | Original C4C | C4C on Arbitrum |
|---|---|---|
| Chain | Polygon | Arbitrum One |
| Address | `0x8Fd0195469b51a935dC3C48617ced6B400E38C9C` | `0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D` |
| Issued | January 2023 | December 3, 2026 |
| Supply | About 10 billion, fixed | Cap of 10 billion; minted only through the migration claim |
| Admin | None (renounced) | Arbitrum Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` |
| Features | Burn, permit, ERC20Votes | Burn, permit, ERC20Votes (timestamp clock), AccessControl |

The new token's minters are the migration contract and its Chainlink CCIP pool (section 5.4).

### 5.2 What C4C does

* **Fee-free giving.** C4C donations carry no platform fee.
* **Voting.** Locked C4C carries voting power for community grants (section 7).
* **Platform benefits.** Holders receive the benefits the platform offers to its community.

The only rights C4C carries are voting power and platform benefits. The platform's fees stay in the Foundation's treasury, and the endowment and Grant Pool pay charities only.

### 5.3 Migration from Polygon

Original holders claim the new C4C one for one.

* **Snapshot.** Every C4C balance on Polygon at block 98,411,706, rebuilt from the token's full transfer history (212 holders). The rebuilt balances sum exactly to the token's total supply.
* **Claim.** `C4CMigration` (`0x7b754dB787A78e9C413004f45f70c295DC25EB3E`) holds a Merkle root of the allocation and mints each holder's C4C when they claim. Nothing is minted before a claim.
* **Opening.** The Safe sets the allocation, then calls `open()`, a one-way switch. Balances held by contracts, such as liquidity pools and Safes, are delivered by the Safe rather than claimed.
* **Status.** The draft allocation is with the Foundation for approval, including how contract-held balances are treated. The claim opens after that approval.

### 5.4 One token on three chains (Chainlink CCIP)

C4C moves between Arbitrum One, Base, Robinhood Chain and BOB, a Bitcoin layer 2, through Chainlink CCIP 2.0. BOB connects to Arbitrum and Base. Moving C4C burns it on the chain it leaves and mints the same amount on the chain it arrives at, so moving never adds to the total supply, and there is no wrapped copy.

| Chain | Contract | Address |
|---|---|---|
| Arbitrum One | Token pool for C4C | `0x51BB2E6FaF394DFD110300CcC4c0A94A2d5325db` |
| Base | C4C (token and pool in one) | `0x9b4088871e767095E2188d05907a5E1318c27af7` |
| Robinhood Chain | C4C (token and pool in one) | `0xaFa6dbd09d1f005fD23016cE4A5521C3A87a4554` |
| BOB | C4C (token and pool in one) | `0xe3F850FEa1cA73442EA618AaD0dc2cfc5d35fe21` |

* **Contracts:** Chainlink's audited CCIP 2.0 contracts, unchanged and verified on Sourcify. C4C on Base and Robinhood Chain has 18 decimals and a maximum of 10 billion, and exists only from transfers in.
* **Limits:** each lane moves at most 100 million C4C at once, refilling about 100 million per day, in each direction.
* **Arrival gas:** the pools pay for the gas to mint on arrival, sized from measurements: 250,000 for Arbitrum, where minting a voting token costs more, and 130,000 for Base, Robinhood Chain and BOB.
* **Control:** each chain's admin Safe owns its pool and is C4C's registered CCIP administrator on that chain.
* **Cost:** senders pay only Chainlink's message fee, about 0.00017 to 0.00019 ETH per transfer in December 2026.

Voting power stays on Arbitrum, where the lock lives.

## 6. The lock and Founder Passes

### 6.1 C4CLock

`C4CLock` (`0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8`, Arbitrum) holds a holder's C4C for a period they choose, from 30 days to one year.

* **Voting power** = amount × (1 + time left in the lock ÷ one year). A fresh one-year lock doubles a holder's power, and the bonus shrinks as the end date nears, reaching the plain amount when the lock ends.
* **A Founder Pass** deposited with the lock adds 25%.
* **Reads** follow ERC-5805 (`getVotes`, `getPastVotes`), so standard governance tools can count it.
* **Withdrawal.** When the lock ends, the holder withdraws exactly what they locked, plus their pass.
* **Control.** The contract has no admin and no function that moves anyone else's tokens. It pays no rewards.

| Example (at the moment of locking) | Voting power |
|---|---|
| 1,000 C4C locked 30 days | about 1,082 |
| 1,000 C4C locked 1 year | 2,000 |
| 1,000 C4C locked 1 year with a Founder Pass | 2,500 |

### 6.2 Founder Passes

`C4CFounderPass` (`0x343Fe1B08b33aa1D6ba5D177922ECa3E15A09e76`, Arbitrum) is a fixed set of 70 NFTs, one for each edition of the 2023 Crypto 4 A Cause collections. All 70 were minted at deployment and no more can be made. Their metadata lives on-chain.

| Holder | Passes |
|---|---|
| Arbitrum Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` | 65 |
| `0xcd2f087ea682beb4541c1654222ab4a1611bc610` | 2 |
| `0x2407b9b56f52e3f5aefc4ab69bd7b269702e6905` | 1 |
| `0x96e0b627454ce3b8c55c6d36b5fcbb13849dc297` | 1 |
| `0x3e8ea88ba0d84d18603cdce3ae2c8867efc50432` | 1 |

The five passes outside the Safe went to the wallets that held the 2023 collections. A pass marks a founding member and adds 25% voting power inside a lock. This program replaces the staking language in the 2023 collection descriptions.

## 7. Community grants

### 7.1 The Grant Pool and how it is split

The Grant Pool (`0xb476C75a30Fa022d993376BCF96855bdf3886d0E`, Arbitrum One) holds USDC for grants. Each epoch, C4C holders vote on how to divide it across charities that have already passed verification.

| Rule | Setting |
|---|---|
| Who can vote | Any wallet with C4C locked in C4CLock; no identity check |
| Vote weight | Lock power: locked C4C × (1 + lock time / 1 year), +25% with a Founder Pass |
| Treasury | The Foundation's treasury Safe can't vote or propose (enforced in `C4CGrantGovernor`) |
| Voting delay / period | 1 day / 5 days |
| Quorum | 1,000,000 lock power voting for or abstain |
| Execution | Through a 2-day Timelock, then `EpochDistributor` pays the charities |

This is plain token voting, as most token communities use. The Foundation's treasury is barred from voting, so it can't decide grants with the C4C it holds. The DAO decides how a pool is divided; which charities are eligible remains with verification and review.

### 7.2 Which C4C votes

The Grant Governor reads votes from the original C4C on Polygon. Voting moves to the new C4C and the lock on Arbitrum once the migration claim is open and holders have claimed.

## 8. The endowment

`StrategicReserve` (`0x49bcc65527d6966F3D83848CF6aeB899Fe47f93e`, Polygon) is a permanent fund for causes.

* It holds native USDC and lends it through a Morpho vault (`0x781FB7F6d845E3bE129289833b04d43Aa8558c42`) via an adapter (`0xeb7d66d5F3576D3534E0B6660A73Cc72bb2C61A5`).
* It pays out only what it holds above its recorded principal. The interest goes to charities and the principal stays invested.
* The admin Safe can lower the recorded principal only to account for a loss in a lending vault.

The endowment and the Grant Pool are deployed and currently unfunded. Their balances are public and read live on crypto4ac.com.

## 9. Control and security

| Role | Who | Notes |
|---|---|---|
| Fee treasury and router admin (Polygon) | Safe `0x6052C6559eD5e5CbE74Ac0D42205Ad4A1CFBEd43` | Owners: a Trezor hardware wallet and the deployment key; one signature required |
| New C4C, migration, Founder Pass and CCIP pool admin (Arbitrum) | Safe `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` | Owners: a Trezor hardware wallet and the deployment key; one signature required |
| C4C and CCIP admin on Base | Safe `0xf0e09Bc074e36086f40787F8A02F1895F429342A` | Owner: the deployment key; one signature required |
| C4C and CCIP admin on Robinhood Chain | Safe `0x6A9edB61177cD3fEc4D7Ff4FA096527C6f168f35` | Owners: a Trezor hardware wallet and the deployment key; one signature required |
| C4C and CCIP admin on BOB | Safe `0x928Fc841fC50568D5Dd233A9855014aD2187Ce83` | Owners: a Trezor hardware wallet and the deployment key; one signature required |
| Endowment, Grant Pool and compliance admin (Polygon) | Safe `0xdF46A5083C01C82b2e70fF97E9cf27fC80000851` | Grant execution runs through the Timelock |
| Grant execution | Timelock `0x850CFD376a719Bb0bFA832d150902B75360269e3` | Proposals come only from the Grant Governor |
| The lock | Nobody | No admin functions |

The deployment key holds no role in any token or pool contract; it acts only as a Safe owner. Raising each Safe's signature threshold is the next step in hardening control.

**Risks.** Smart contracts can contain errors. Wallets can be lost. A lending vault can lose value, which the endowment's principal would reflect. Laws on digital assets can change. C4C's price can fall to zero.

## 10. Contracts

Source code is verified on Sourcify (exact match) for every contract below except the ComplianceRegistry and the ERC4626YieldAdapter on Polygon, whose verification is pending.

**Arbitrum One (42161)**

| Contract | Address |
|---|---|
| C4C | `0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D` |
| C4CMigration | `0x7b754dB787A78e9C413004f45f70c295DC25EB3E` |
| C4CLock | `0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8` |
| C4CFounderPass | `0x343Fe1B08b33aa1D6ba5D177922ECa3E15A09e76` |
| Admin Safe | `0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363` |
| CCIP token pool | `0x51BB2E6FaF394DFD110300CcC4c0A94A2d5325db` |

**Base (8453)**

| Contract | Address |
|---|---|
| C4C (CCIP token and pool) | `0x9b4088871e767095E2188d05907a5E1318c27af7` |
| BtcDonationRouter (Bitcoin donations, 2.5% fee) | `0x1BF41EDfc07A9E73ED61BDA50086C664003297D1` |
| Admin Safe | `0xf0e09Bc074e36086f40787F8A02F1895F429342A` |

**Robinhood Chain (4663)**

| Contract | Address |
|---|---|
| C4C (CCIP token and pool) | `0xaFa6dbd09d1f005fD23016cE4A5521C3A87a4554` |
| Admin Safe | `0x6A9edB61177cD3fEc4D7Ff4FA096527C6f168f35` |

**BOB (60808)**

| Contract | Address |
|---|---|
| C4C (CCIP token and pool) | `0xe3F850FEa1cA73442EA618AaD0dc2cfc5d35fe21` |
| Admin Safe | `0x928Fc841fC50568D5Dd233A9855014aD2187Ce83` |

**Polygon (137)**

| Contract | Address |
|---|---|
| DonationRouter | `0x0c7401acDde45f81060c6B9e5bf8b0DB21dAe15d` |
| Treasury Safe | `0x6052C6559eD5e5CbE74Ac0D42205Ad4A1CFBEd43` |
| Original C4C | `0x8Fd0195469b51a935dC3C48617ced6B400E38C9C` |
| StrategicReserve (endowment) | `0x49bcc65527d6966F3D83848CF6aeB899Fe47f93e` |
| ERC4626YieldAdapter | `0xeb7d66d5F3576D3534E0B6660A73Cc72bb2C61A5` |
| ComplianceRegistry | `0xD33DBb5811a413e17961DfC1Bc1ec447297983f3` |
| GrantGovernor | `0x0B0AEAb7177B4001568Cc3737E4648e9a04bE65D` |
| GrantPool | `0xDD1a5dc28eB0Be7fCA13fF31D650C0C2e6197A52` |
| EpochDistributor | `0x7A68532440236D9506F91e89086d9557332316A8` |
| Timelock (2 days) | `0x850CFD376a719Bb0bFA832d150902B75360269e3` |
| Admin Safe | `0xdF46A5083C01C82b2e70fF97E9cf27fC80000851` |

## 11. Roadmap

1. **Open the migration claim** once the Foundation approves the allocation.
2. **Move grant voting** to the new C4C and the lock on Arbitrum.
3. **Fund the endowment and the Grant Pool.**
4. **Raise the Safes' signature thresholds.**

---

_Crypto 4 A Cause Foundation operates crypto4ac.com. It is a for-profit company (a C corporation). This paper describes software and tokens and is not an offer of securities or investment advice. Donors' tax treatment depends on each charity's status; ask a tax adviser._
