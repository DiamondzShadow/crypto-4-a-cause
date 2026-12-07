# Bitcoin for Crypto 4 A Cause: routes compared

_December 4, 2026; updated December 5. Route A is live (see "Added December 5")._

The question: how do we bring real Bitcoin into Crypto 4 A Cause, for donations, for the token, and for treasury and baskets? Bitcoin itself cannot run our contracts, so every route either moves BTC value onto a chain that can, or hands the BTC to a company that converts it. Three routes are worth comparing.

## Recommendation

1. **Donations in native BTC: BOB Gateway (Route A).** A donor sends BTC from any Bitcoin wallet in one transaction and the charity receives USDC on a chain we already use. Nothing is held by the Foundation, which keeps our "we never hold a donation" model intact.
2. **C4C on a Bitcoin layer 2: BOB, not Rootstock (Route C).** BOB has direct Chainlink CCIP 2.0 lanes to Arbitrum and Base, so C4C reaches it with the same deploy we just ran. Rootstock connects only to Ethereum on CCIP.
3. **Payment processors (Route B) for charities, not for the platform.** A processor takes custody and settles to a bank account. That fits a charity's own fundraising (for example The Giving Block), not a platform that promises it never holds donations.

## Route A: native BTC donations through BOB Gateway

**How it works.** BOB Gateway accepts native BTC in a single Bitcoin transaction. A solver then delivers the asset the donor picked on the destination chain from its own inventory: USDC, USDT, cbBTC, WBTC and others. No wrapping step for the donor, no bridge to operate.

```mermaid
sequenceDiagram
  participant Donor as Donor's Bitcoin wallet
  participant GW as BOB Gateway (solver)
  participant Chain as Base or Arbitrum
  participant Charity as Charity's verified wallet
  Donor->>GW: BTC, one Bitcoin transaction
  GW->>Chain: delivers USDC (or cbBTC)
  Chain->>Charity: to the verified wallet (v0) or through our split contract (v1)
```

**Two versions.**

| | v0: direct | v1: with the platform fee |
|---|---|---|
| What arrives | USDC (or cbBTC) straight to the charity's verified wallet | USDC to a small contract that splits 97.5% / 2.5% like `DonationRouter` |
| New contracts | None | One, using Gateway's destination-call ("strategy") support |
| Platform fee | None | 2.5%, same as USDC donations today |
| Work | Front end + Gateway SDK quote and order flow | v0 + contract, tests, audit review |

**What to confirm first.**
- **Destination chains.** Base and Arbitrum appear in every source; Polygon, where `DonationRouter` lives today, does not. v1 likely means a `DonationRouter` on Base (same audited code) rather than Polygon.
- **Fees.** Set by the liquidity providers; reported at about 0.20% under 0.01 BTC and 0.10% for 0.01–0.1 BTC. Quote live through the SDK (`@gobob/bob-sdk`, `GatewaySDK`).
- **Destination calls.** Confirm the strategy / composer interface on the canonical docs (`docs.gobob.xyz`) before designing v1.
- **Receipts.** A BTC gift arrives as USDC. The donation record and the charity's acknowledgment should show the BTC sent and the USDC received.

### Decided December 4, 2026: v1 with the fee, built as per-charity forwarders

BOB Gateway's custom strategies (calling a contract on delivery) were removed ("Custom strategies (`strategyTarget` / `strategyMessage`) and gas refills were removed. The API rejects them on every version", docs.gobob.xyz/gateway/technical). Gateway can still deliver to any address, so the fee is enforced after delivery instead:

- `BtcDonationRouter` on Base (`contracts/src/BtcDonationForwarder.sol`) gives each verified charity its own **donation address**: a minimal forwarder contract at a deterministic address (`forwarderFor(charity)`), known before it is deployed.
- The site asks Gateway for a BTC → USDC (or cbBTC) quote with `toUserAddress` = that charity's forwarder.
- When the order completes, anyone (normally our server) calls `flush(charity, token)`: in one transaction the forwarder pays 97.5% to the charity and 2.5% to the treasury Safe, and emits `Donated`.
- Only charities marked verified on-chain (`setCharity`, by the admin Safe or a curator it appoints) get a donation address or a payout, so every `Donated` event names a verified charity; zero, the router, the treasury and the implementation can never be one. If a charity is de-verified, funds already at its address wait there and pay out if it is verified again.
- Same rules as `DonationRouter`: fee capped at 5% in code, Chainalysis sanctions check on the charity (Base oracle `0x3A91A31cB3dC49b4db9Ce721F50a9D076c8D739B`), pausable, admin = Base Safe. Nothing can send a forwarder's funds anywhere but its charity and the fee; accepted tokens are allowlisted (USDC, cbBTC).
- Gateway's own affiliate fee would pay USDT on Ethereum instead, so it is not used.



| Processor | What it does | Fit |
|---|---|---|
| **The Giving Block** (Shift4) | Crypto, stock and card donations for nonprofits; the charity receives cash and is relieved of crypto custody and compliance | Best for charities themselves; we can point listed charities to it |
| **OpenNode** | Bitcoin API, on-chain and Lightning; settles in BTC or converts to USD, EUR, GBP | Good BTC and Lightning checkout; BTC-focused |
| **BitPay** | Accepts BTC and other assets; settles in fiat or crypto; about 1–2% plus $0.25 | General merchant checkout |
| **CoinGate** | About 1%; settles in fiat or crypto, USDC reportedly available | General merchant checkout |

**Why not for the platform's own donations.** A processor takes custody of the gift and settles to an account it pays out to. If that account is the Foundation's, the Foundation holds donations, which is exactly what crypto4ac.com tells donors it never does, and it raises money-transmission and charitable-solicitation questions for counsel. Coinbase's self-custodial Commerce product also closed outside the US and Singapore after March 31, 2026, so it is not a long-term option.

**Where it does fit.** The Giving Block (or similar) for each charity's own BTC fundraising, linked from its listing; or OpenNode for platform revenue (not donations), such as paying for services in BTC over Lightning.

### Added December 5, 2026: cbBTC payouts and an exchange relay

**First completed donation (December 5).** 25,000 sats from a personal wallet (Bitcoin tx `4aafaabf9ae3bd08e016245685bc3cfa6f5831ed7892341f0c5f8e1b4589546b`) became 10.732066 USDC at the test charity's forwarder; the flush (`0xd130bceb4f1f18c4db33fceb7899c5c63a198632544c69887dd5872bb1665838`) paid 10.463765 USDC to the charity and 0.268301 USDC to the treasury. $11.24 of BTC in, so Gateway's spread at the minimum was about 4.5%. Payment to recorded donation took about 64 minutes.

**cbBTC payouts (live with this change).** A charity can receive Bitcoin donations as cbBTC instead of USDC (`PUT /api/applications/:id/btc-payout`, a card on its dashboard). Gateway routes BTC to cbBTC on Base through Across, which needs at least 3% slippage; quotes on December 5: 100,000 sats to 97,411 sats of cbBTC, 25,000 to 24,013. The router already accepts cbBTC (`acceptedToken` is true), so no contract change was needed. Each order stores its payout token, so a change applies only to new donations.

**Why exchanges fail.** Exchanges and apps take their withdrawal fee out of the amount sent (Coinbase took 420 sats), and Gateway refunds a payment below its quote. They also hold a send to a new address for 15 minutes or more, while a Gateway order stops taking payment 10–11 minutes after it is made. Both test payments from Coinbase on December 4 were refunded.

**The exchange relay (built; off until the custody question is settled).** An exchange donor pays a Bitcoin address of the Foundation's (BIP84, one per donation, from `C4C_BTC_RELAY_XPRV`) that never expires and takes any amount. Once everything there has one confirmation, the server makes a Gateway order for what arrived less this hop's network fee, signs the payment to Gateway's address and hands it over with `PATCH /v4/register-tx`, which validates and broadcasts it; Gateway's 10-minute window never comes into it. The signed transaction is stored before it is registered; an attempt that was never broadcast and whose order expired is dropped and redone. Too little to convert goes back to the donor's refund address. **This holds the donor's BTC for the time it takes to confirm (roughly 10–60 minutes), which the site, the donation disclosure, the listing agreement and the counsel checklist all say the Foundation never does.** With the key unset the site offers exchange donors the earlier flow (a 10-minute address and a fee buffer). Turning it on needs the owner's decision, counsel's view on money transmission, and new disclosure text.

### Added December 5, 2026: charity Bitcoin vaults (the no-custody answer for Cash App and exchanges)

A charity that wants Bitcoin chooses "Bitcoin" as its payout and sets up a vault: its browser makes 12 words and sends only the BIP48 account xpub (`m/48'/0'/0'/2'`). Each donation gets its own P2WSH address with the miniscript `or_d(multi(2,C,P),and_v(v:pk(R),older(52560)))`: C = charity xpub/0/i, P = platform co-signer xpub/0/i, R = charity xpub/1/i.

- **Donors**: any wallet, exchange or app (Cash App, Coinbase): any amount, no deadline, no Gateway, no conversion. The gift is recorded (97.5%, fee owed) at the first confirmation.
- **Claim**: the charity's browser builds and signs the spend of all its confirmed coins; the server checks that every input is the charity's, that the treasury (`C4C_BTC_TREASURY_ADDRESS`) gets at least 2.5% of what is spent, and the network fee is sane, verifies the charity's signatures, adds its own, asks Bitcoin Core (`testmempoolaccept` via Alchemy) and broadcasts.
- **No custody**: the platform holds one of two keys and cannot move coins alone. After 52,560 blocks the charity's R key alone can move each coin (the dashboard signs that spend; the descriptor imports into Liana or Bitcoin Core).
- **Alerts**: dashboard alerts for every confirmed donation (all assets), vault claims and weekly reminders for unclaimed Bitcoin; emailed through Resend when `C4C_RESEND_API_KEY` and `C4C_NOTIFY_FROM` are set.
- **Proof before money**: `server/scripts/vault-regtest.ts` (local regtest node: claim accepted, platform alone rejected, recovery rejected until block 52,560 then accepted) and `server/scripts/vault-mainnet-check.ts` (a few thousand sats on mainnet, Bitcoin Core's verdict through Alchemy). The vault is off until `C4C_BTC_COSIGNER_XPRV` and `C4C_BTC_TREASURY_ADDRESS` are set.

## Route C: a Bitcoin layer 2 for C4C, baskets and treasury

| | Rootstock (chain 30) | BOB (chain 60808) |
|---|---|---|
| What it is | Bitcoin sidechain, merge-mined, runs the same kind of contracts we deploy | Hybrid Bitcoin / Ethereum layer 2 |
| Gas token | RBTC (BTC moved in through the PowPeg) | ETH |
| Moving BTC in | PowPeg: about 100 Bitcoin blocks in (about 16–17 hours), about 200 out (about 33 hours); a 5-of-9 federation multisig is the main trust assumption | BOB Gateway, one Bitcoin transaction |
| Chainlink CCIP 2.0 lanes (checked December 4, 2026) | **Ethereum only** | **Arbitrum, Base**, Ethereum, Polygon, BNB, Avalanche and others |
| C4C over CCIP | Needs an Ethereum hop: a fourth C4C node on Ethereum (expensive gas) | Direct from Arbitrum and Base, same `ccip/deploy.sh` pattern |
| Our RPC (Uniblock) | Works (checked) | Works (checked) |
| DeFi | About $98M TVL (March 2026), down from about $260M; stablecoins DOC (BTC-backed) and USDRIF (RIF-backed) | Bitcoin-focused DeFi; wrapped BTC from many issuers |

**C4C on BOB, step by step** (the CCIP route we already proved):
1. Deploy a `CrossChainPoolToken` C4C on BOB, owned by a new BOB Safe.
2. Add BOB as a remote chain on the Arbitrum, Base and Robinhood pools; set the arrival gas budget for BOB from a fork measurement.
3. Register through the BOB Safe, move pool ownership to it, rehearse on forks, then run on mainnet. Roughly one working day.

**Baskets and treasury.** For a BTC basket or a BTC revenue reserve, cbBTC on Base remains the simplest (deepest BTC on the chain our baskets already use). A Bitcoin layer 2 adds value only if being on Bitcoin matters for the brand.

## Decisions needed

1. Approve **Route A v0** (BTC → USDC straight to the charity, no platform fee) as the first step?
2. Should BTC gifts carry the 2.5% fee (v1, a new contract on Base)?
3. Add **BOB** as C4C's fourth CCIP chain? (Rootstock only if Rootstock specifically is wanted; it needs an Ethereum node.)
4. Counsel: tax receipts for BTC gifts delivered as USDC; whether any processor route makes the Foundation a holder of donations.

## Sources

- CCIP chains and lanes: Chainlink CCIP API (`api.ccip.chain.link/v2`), queried December 4, 2026.
- Rootstock: [rsk.zone](https://rsk.zone/), [Spark: Rootstock analysis](https://www.spark.money/research/rootstock-rsk-evm-bitcoin-analysis), [Rootstock tokens](https://rootstock.io/blog/rootstock-ecosystem-tokens/), [Rootstock PowPeg peg-in guide](https://dev.rootstock.io/resources/guides/powpeg-app/pegin/), [Coin Bureau review](https://coinbureau.com/review/what-is-rootstock-crypto).
- BOB Gateway: [BOB Gateway tutorial](https://www.gobob.xyz/en/blog/how-to-swap-btc-on-bob-gateway), [Native BTC to wBTC.OFT](https://www.gobob.xyz/en/blog/btc-to-wbtc), [Does Gateway require wrapped BTC?](https://dev.to/0xnewbiewhermes/does-bob-gateway-require-wrapped-btc-to-move-bitcoin-cross-chain-12f9), [BOB Gateway docs (preview build)](https://bob-docs-a3sfrw7hk-distributed-crafts.vercel.app/docs/gateway); canonical docs at docs.gobob.xyz.
- Processors: [The Giving Block 2026 annual report](https://www.businesswire.com/news/home/20260304117830/en), [The Giving Block joins Shift4](https://thegivingblock.com/updates/news/the-giving-block-joins-shift4-to-become-the-leaders-in-nonprofit-innovation-drive-mainstream-crypto-adoption/), [OpenNode Bitcoin API](https://opennode.com/bitcoin-api/), [OpenNode settlement](https://opennode.com/bitcoin-transfer-settlement/), [Crypto payment providers compared](https://www.chargeflow.io/blog/crypto-payment-service-provider), [Gateway fees 2026](https://www.pixelwebsolutions.com/top-crypto-payment-gateways/), [Stablecoins on Stripe](https://eco.com/support/en/articles/14895618-how-to-accept-stablecoins-on-stripe-complete-guide-2026).
