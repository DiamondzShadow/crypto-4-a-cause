---
cover: .gitbook/assets/cover-litepaper.png
coverY: 0
---

# Crypto 4 A Cause — Litepaper

_December 2026_

## The idea

Giving with crypto should be as direct as handing a check to a charity you trust, and as checkable as a public ledger. Crypto 4 A Cause is built around that: verified charities, gifts that go straight from your wallet to theirs, and a token that gives its holders a say in where community grants go.

## Three parts

**1. A donation platform with vetted charities.** Every charity on crypto4ac.com applies itself and passes four checks before it is listed:

1. Its own representative signs up and accepts the Charity Listing Agreement.
2. It proves it controls its payout wallet by signing a one-time message.
3. Sumsub verifies its registration documents and the people who run it, and screens them against sanctions lists.
4. A reviewer approves it, and the server refuses an approval while either check is missing.

**2. Gifts only the charity can collect.** C4C moves straight from the donor's wallet to the charity's verified wallet. USDC waits in a public contract on Arbitrum under the charity's wallet, and the charity collects it by claiming, which is when it accepts the 2.5% fee. Nobody else can move it; if it sits unclaimed for a year, the donor can take it back.

| You give | The charity receives | The platform receives |
|---|---|---|
| 100 USDC | 97.50 USDC, or 98.00 if it has 1,000,000 C4C locked | 2.50 USDC (2.5% fee), or 2.00 (2%) |
| C4C | All of it | No fee |
| Bitcoin | USDC or cbBTC on Base (the charity's choice), 97.5% after BOB Gateway's conversion fee | 2.5% |

The fee is set to 2.5% and capped at 5% in the donation contract. A sanctions oracle blocks listed wallets. The fee is revenue of Crypto 4 A Cause Foundation and is held in its treasury Safe.

**3. C4C, the community token.** C4C lives on Arbitrum with a fixed cap of 10 billion, and moves to Base, Robinhood Chain and BOB (a Bitcoin layer 2) through Chainlink CCIP as the same token. It does four things:

* **Donate fee-free.** C4C gifts carry no platform fee.
* **Lower a charity's fee.** A charity with 1,000,000 C4C locked pays 2% instead of 2.5% when it claims USDC gifts.
* **Vote.** Lock C4C for 30 days to a year to get voting power that grows with the lock length.
* **Belong.** 70 Founder Passes mark the 2023 founding community and add 25% voting power when locked.

The only rights C4C carries are voting power and platform benefits. Fees, revenue and the endowment stay with the Foundation and the charities.

## Where grants come from

* **The endowment** is a contract on Arbitrum that lends USDC through an interest vault the Foundation's Safe selects, and pays charities only what it holds above its principal. The interest goes out and the principal stays.
* **The Grant Pool** holds USDC for community grants. C4C holders vote each epoch on how to split it across charities that are already vetted. One unit of lock power is one vote, with no identity check, and the Foundation's treasury can't vote.

## Moving to Arbitrum

The original C4C (2023) lives on Polygon. The new C4C on Arbitrum is ready, and original holders will claim it one for one from a snapshot of every Polygon balance. The claim opens once the Foundation approves the final allocation. Until then the new token has no supply, and grant voting runs on the original C4C on Polygon.

## Where things stand (December 4, 2026)

| | Status |
|---|---|
| Donation platform and charity claims | Live on Arbitrum |
| Bitcoin donations | Live: BOB Gateway to USDC or cbBTC on Base, split by the BtcDonationRouter |
| C4C on Arbitrum, lock, Founder Passes | Deployed; 70 passes minted |
| Migration claim | Ready; opens after the allocation is approved |
| Endowment and Grant Pool | On Arbitrum; not yet funded |
| Cross-chain C4C (Chainlink CCIP) | Live: Arbitrum, Base, Robinhood Chain and BOB |

## Read next

The [whitepaper](whitepaper.md) covers every mechanism, contract address and rule. The [diagrams](how-it-works.md) show each flow.

---

_Crypto 4 A Cause Foundation operates crypto4ac.com. It is a for-profit company (a C corporation). Donors' tax treatment depends on each charity's own status; ask a tax adviser. C4C's price can fall to zero. This paper describes software and tokens and is not an offer of securities or investment advice._
