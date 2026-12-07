---
cover: .gitbook/assets/cover-how-it-works.png
coverY: 0
---

# How Crypto 4 A Cause works

Each diagram shows one flow. Addresses are listed in full in the [whitepaper](whitepaper.md#10-contracts).

## 1. The whole program

```mermaid
flowchart LR
  D([Donor]) -->|USDC or C4C| P[crypto4ac.com]
  P -->|USDC| R[DonationRouter<br/>Polygon]
  R -->|97.5%| CH([Verified charity])
  R -->|2.5% fee| T[(Treasury Safe)]
  P -->|C4C, no fee| CH
  H([C4C holder]) -->|lock| L[C4CLock<br/>Arbitrum]
  L -->|voting power| G[Grant voting]
  G -->|epoch split| GP[(Grant Pool)]
  GP -->|USDC| CH
  E[(Endowment)] -->|interest only| CH
```

## 2. How a charity gets listed

```mermaid
flowchart TD
  A[Charity's representative applies<br/>and accepts the Listing Agreement] --> B[Payout wallet signs<br/>a one-time message]
  B --> C[Sumsub verifies registration, owners<br/>and sanctions screening]
  C --> D{Reviewer approves}
  D -->|wallet and business checks passed| E([Listed: can receive donations])
  D -->|a check is missing| F[Server refuses the approval]
```

## 3. A USDC donation

```mermaid
sequenceDiagram
  participant Donor as Donor's wallet
  participant Router as DonationRouter (Polygon)
  participant Oracle as Sanctions oracle
  participant Charity as Charity's verified wallet
  participant Safe as Treasury Safe
  participant Server as crypto4ac.com server
  Donor->>Router: donate(charity, 100 USDC)
  Router->>Oracle: is the donor or charity sanctioned?
  Oracle-->>Router: no
  Router->>Charity: 97.50 USDC
  Router->>Safe: 2.50 USDC
  Router-->>Server: Donated event
  Server->>Server: record the gift in the donor's history
```

## 4. A Bitcoin donation

```mermaid
sequenceDiagram
  participant Donor as Donor's Bitcoin wallet
  participant Site as crypto4ac.com
  participant Gateway as BOB Gateway
  participant Fwd as Charity's donation address (Base)
  participant Router as BtcDonationRouter (Base)
  participant Charity as Charity's verified wallet
  participant Safe as Treasury Safe
  Donor->>Site: charity, amount, refund address
  Site->>Gateway: quote and order
  Gateway-->>Site: Bitcoin deposit address and exact amount
  Donor->>Gateway: sends the exact BTC
  Gateway->>Fwd: USDC or cbBTC on Base
  Site->>Router: flush(charity, token)
  Router->>Charity: 97.5%
  Router->>Safe: 2.5%
  Site->>Site: record the gift
```

Any Bitcoin wallet or exchange can pay: the donor sends to the address shown, or scans its QR code. Each address takes payment for 10 minutes, and the page counts the time down. When it runs out with nothing received, the donor gets a new address for the same donation in one click. Exchanges often hold a send to a new address for longer than that, so the page advises withdrawing to your own wallet first and donating from there. The site follows the payment on the Bitcoin network itself. Every donation has its own link, the browser that started it remembers it, and the donor can find it again with the refund address they gave. If the conversion can't complete, BOB Gateway returns the Bitcoin to that refund address.

Each charity chooses how its Bitcoin donations arrive, on its dashboard: USDC, which holds its dollar value, or cbBTC, Bitcoin on Base backed 1:1 by Coinbase, whose value moves with Bitcoin. Either way the same `BtcDonationRouter` splits it 97.5% to the charity's verified wallet and 2.5% to the treasury in one transaction. A donation keeps the choice that was in place when it started.

**Bitcoin, kept as Bitcoin.** A charity can also take Bitcoin itself, into its own Bitcoin vault. Each donation gets its own address there (a `bc1q…` address that Cash App, Coinbase and every other wallet can pay), with no time limit and no exact amount, and the gift never leaves Bitcoin. Moving coins out of the vault takes two keys: the charity's, made from 12 words in its own browser that the platform never sees, and the platform's. The charity claims from its dashboard to any Bitcoin address, including its own exchange account; the platform adds its signature only to a claim that pays the 2.5% fee, so the fee is taken at that moment and the platform can never move a charity's Bitcoin on its own. If the platform ever disappears, the charity can move each gift with its own key alone once it is 52,560 blocks (about a year) old. Charities get an alert on their dashboard, and by email, for every donation, every claim, and Bitcoin left unclaimed.

## 5. Moving from Polygon to Arbitrum

```mermaid
flowchart LR
  S[Polygon snapshot<br/>block 98,411,706<br/>212 holders] --> A[Allocation<br/>Merkle root]
  A -->|Foundation approves| O[Safe: setAllocation, then open<br/>one-way]
  O --> C{Holder type}
  C -->|wallet| CL[Holder claims;<br/>C4C minted 1:1]
  C -->|contract or Safe| DV[Safe delivers]
  CL --> N([New C4C on Arbitrum])
  DV --> N
```

## 6. Locking and voting power

```mermaid
flowchart TD
  H([Holder]) -->|C4C, 30 days to 1 year| L[C4CLock]
  FP([Founder Pass]) -.->|optional| L
  L --> P["Voting power = amount × (1 + time left ÷ 1 year)<br/>× 1.25 with a Founder Pass"]
  P --> V[Read by governance through getVotes]
  L -->|lock ends| W([Holder withdraws the same C4C and the pass])
```

| At the moment of locking 1,000 C4C | Power |
|---|---|
| 30 days | about 1,082 |
| 1 year | 2,000 |
| 1 year with a Founder Pass | 2,500 |

The bonus shrinks as the end date nears and reaches the plain amount when the lock ends.

## 7. Community grants each epoch

```mermaid
flowchart TD
  F[(Grant Pool: USDC)] --> P[Proposal: how to split<br/>across vetted charities]
  P --> V["Locked C4C votes<br/>one unit of lock power = one vote;<br/>the treasury can't vote"]
  V -->|about 5 days| Q{Quorum met?}
  Q -->|yes| T[Timelock: 2 days]
  T --> X[EpochDistributor pays each charity]
  Q -->|no| N[No payout this epoch]
```

## 8. The endowment

```mermaid
flowchart LR
  IN([Contributions in USDC]) --> R[StrategicReserve]
  R -->|lends| M[Morpho USDC vault]
  M -->|interest| R
  R -->|only what it holds above principal| CH([Charities])
  R -.->|principal stays invested| R
```

## 9. C4C across chains (Chainlink CCIP)

```mermaid
flowchart LR
  A[C4C on Arbitrum<br/>home, voting] <-->|burn here, mint there| B[C4C on Base]
  A <-->|burn here, mint there| R[C4C on Robinhood Chain]
  B <-->|burn here, mint there| R
  A <-->|burn here, mint there| BOB[C4C on BOB<br/>Bitcoin layer 2]
  B <-->|burn here, mint there| BOB
```

Moving C4C never changes the total supply. Each lane moves at most 100 million C4C at once and refills about 100 million per day.

## 10. Who controls what

```mermaid
flowchart TB
  subgraph Arbitrum
    SA[Admin Safe] --> TK[C4C token]
    SA --> MG[C4CMigration]
    SA --> FPC[C4CFounderPass]
    LK[C4CLock: no admin]
  end
  subgraph Polygon
    ST[Treasury Safe] --> DR[DonationRouter]
    SP[Admin Safe] --> RS[StrategicReserve]
    SP --> GPL[GrantPool]
    SP --> CR[ComplianceRegistry]
    GV[GrantGovernor] --> TL[Timelock 2 days] --> ED[EpochDistributor]
  end
```

_Crypto 4 A Cause Foundation operates crypto4ac.com. It is a for-profit company (a C corporation)._
