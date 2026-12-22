# Crypto 4 A Cause

**Give to causes you can check for yourself.** Crypto 4 A Cause is a giving platform on **Arbitrum One**: donors give
USDC, C4C or Bitcoin to vetted charities, every gift waits under the charity's own wallet until the charity claims it,
and the platform never holds the money.

Live at **[crypto4ac.com](https://crypto4ac.com)** · Papers: [whitepaper](docs/papers/whitepaper.md),
[how it works](docs/papers/how-it-works.md) · Article: [A gift should travel like a sealed letter](https://diamondz.one/journal/give-to-causes-you-can-check/)

*Snapshot of the live code as of December 22, 2026 (Give with Face ID and Give privately, with paying from AnomaPay, included). 174 contract tests (`forge test`) and 306 end-to-end API checks
(`server/scripts/e2e.ts`). The contracts have not had an external audit.*

## How it works

1. **A charity lists itself.** It proves its payout wallet by signature, passes business verification (Sumsub), and,
   for US charities, is matched against the IRS list of tax-exempt organizations (Publication 78). A reviewer approves it.
2. **A donor gives.**
   - **USDC** goes into `CharityClaims` on Arbitrum under the charity's wallet. The charity claims it when ready and
     accepts the 2.5% platform fee in the same transaction (2% if it has 1,000,000 C4C locked). Claims are gasless:
     the charity signs an EIP-712 message and a keeper submits it. A gift unclaimed after a year can go back to the donor.
   - **C4C** goes straight to the charity's wallet, with no fee.
   - **Bitcoin, two ways:** the charity chooses. Either it stays Bitcoin in the charity's own two-key vault (P2WSH:
     the charity's key and a platform co-signer that signs only claims paying the fee; the charity alone after a
     year), or it is converted on arrival by BOB Gateway to USDC or cbBTC on Base and split 97.5% / 2.5% on-chain.
     A vault takes Bitcoin from any wallet, exchange or Cash App; a conversion is sent from the donor's own wallet.
3. **C4C holders steer grants.** Locked C4C (`C4CLock`) is voting power over how a grant pool is shared among listed
   charities (`C4CGrantGovernor` → 2-day `Timelock` → `EpochDistributor`). The treasury Safe can't vote.

C4C is a governance and utility token: no share of fees, revenue or profits. C4C bridges between Arbitrum, Base,
Robinhood Chain and BOB on Chainlink CCIP 2.0.

## On Arbitrum One

All administered by the Arbitrum Safe [`0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363`](https://arbiscan.io/address/0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363); sources verified on Sourcify.

| Contract | Address |
|---|---|
| CharityClaims (USDC gifts, fee at claim) | [`0x1AC1890FBe14C3d923f77BFc58824Fa1593f0E1e`](https://arbiscan.io/address/0x1AC1890FBe14C3d923f77BFc58824Fa1593f0E1e) |
| PrivateGifts (gives into CharityClaims with no donor wallet on the record) | [`0xF8FdE3050f22C501CA902F838fa6128B256903EC`](https://arbiscan.io/address/0xF8FdE3050f22C501CA902F838fa6128B256903EC) |
| C4C token | [`0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D`](https://arbiscan.io/address/0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D) |
| C4CLock (voting power, fee discount) | [`0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8`](https://arbiscan.io/address/0x0f9f1929f3eF18DCD1Fc5d6682A725CcD083c9b8) |
| C4C Founder Pass (70, fixed) | [`0x343Fe1B08b33aa1D6ba5D177922ECa3E15A09e76`](https://arbiscan.io/address/0x343Fe1B08b33aa1D6ba5D177922ECa3E15A09e76) |
| C4CGrantGovernor | [`0x0fed52063C876eB70219E58Ab6C6578bF3d0ee84`](https://arbiscan.io/address/0x0fed52063C876eB70219E58Ab6C6578bF3d0ee84) |
| GrantPool | [`0xb476C75a30Fa022d993376BCF96855bdf3886d0E`](https://arbiscan.io/address/0xb476C75a30Fa022d993376BCF96855bdf3886d0E) |
| Timelock (2 days) | [`0xe021a9b8C9939a32D7979cF05eB010AC38224334`](https://arbiscan.io/address/0xe021a9b8C9939a32D7979cF05eB010AC38224334) |
| EpochDistributor | [`0xF71372dD4b54C755a96cA49b7aB8D95c80671265`](https://arbiscan.io/address/0xF71372dD4b54C755a96cA49b7aB8D95c80671265) |
| StrategicReserve (endowment) | [`0xA7Be81eB6e8Ce363D73387d1898A6cC3e2d2488D`](https://arbiscan.io/address/0xA7Be81eB6e8Ce363D73387d1898A6cC3e2d2488D) |
| CCIP 2.0 BurnMintTokenPool (C4C) | [`0x51BB2E6FaF394DFD110300CcC4c0A94A2d5325db`](https://arbiscan.io/address/0x51BB2E6FaF394DFD110300CcC4c0A94A2d5325db) |

Full record, including Base, BOB and Robinhood Chain: [docs/DEPLOYMENTS.md](docs/DEPLOYMENTS.md).

## What's in this repository

| Folder | What |
|---|---|
| `contracts/` | Solidity (Foundry, OpenZeppelin 5): CharityClaims, C4CLock, governance, Founder Pass, endowment, Bitcoin donation router |
| `ccip/` | Chainlink CCIP 2.0 setup for C4C across Arbitrum, Base, Robinhood Chain and BOB |
| `src/` | The site: React, Vite, Tailwind, thirdweb in-app wallets (email, Google or a passkey) |
| `src/components/donate/GiveWithFaceId.tsx`, `src/lib/permit.ts` | Give with Face ID: a passkey wallet in one step; USDC gifts in one signature (EIP-2612 permit + `CharityClaims.donateWithPermit`); card or Apple Pay top-up to the donor's own wallet; "Own your key" with a passkey-only Coinbase Smart Wallet, checked on chain by Arbitrum's P-256 precompile |
| `contracts/src/PrivateGifts.sol`, `src/pages/GivePrivately.tsx`, `src/lib/privateGift.ts` | Give privately (crypto4ac.com/give-privately): the gift lands in CharityClaims under the charity with the PrivateGifts contract as giver; the donor keeps a sealed receipt (keccak256 of a browser-made secret, the charity, the amount and a private note) that a charity checks in the browser against the chain. The callers are screened against the sanctions list, and gifts unclaimed after a year and a month move on to a fixed fallback charity. 9 Arbitrum fork tests. |
| `src/lib/anomaGift.ts`, `src/components/give/AnomaPayGift.tsx`, `scripts/anomapay-fork-test.sh` | Give privately from AnomaPay: see below |
| `src/components/onyx/` | The homepage from our Onyx design: a sunflower drafted in 3D on a 2D canvas, roots routed (A*) around the text to the three ways to give, a garden the wind carries off; Photo, Paper or Ink |
| `server/` | The API (Bun, Hono, MongoDB): applications and checks, gasless claims, Bitcoin vaults and conversion, alerts, the review desk |
| `keepers/` | Background jobs |
| `docs/` | Papers, legal drafts shown on the site, Bitcoin routes design, deployment record |


## Give privately from AnomaPay

On crypto4ac.com/give-privately, "From AnomaPay" lets a donor give from their shielded [AnomaPay](https://anomapay.app) balance:

1. The page makes a one-time AnomaPay account for the gift, from a random key held only in the donor's browser and
   in a key file they download.
2. The donor sends USDC on Arbitrum to its address from their own AnomaPay account: a private transfer.
3. The page builds one AnomaPay transaction with the AnomaPay SDK (`@anomaorg/anoma-app-sdk` 2.0.1) and signs it in
   the browser. The USDC leaves the shielded pool to AnomaPay's GenericCallForwarder, which in the same transaction
   approves exactly the gift amount to PrivateGifts and calls `give(charity, amount, receipt)`.

On chain, the payer is AnomaPay's shared forwarder, used by everyone who pays from AnomaPay, and the donor of record is
PrivateGifts. The donor's receipt is sealed for the final amount, as for any private gift.

Safeguards: AnomaPay's Arbitrum protocol adapter and both forwarders are pinned in the code, and a configuration naming
others is refused; the fee can't exceed the one shown to the donor; a failed attempt returns to the balance, from
which the donor can give again or send everything back to their own AnomaPay address.

| AnomaPay on Arbitrum | Address |
|---|---|
| Protocol adapter | [`0xA9aA67D47688DAD3617F769f35565e1d57460Dd7`](https://arbiscan.io/address/0xA9aA67D47688DAD3617F769f35565e1d57460Dd7) |
| GenericCallForwarder | [`0x3d1b38a35233f5ea0f5a5d52784d9aba7559b18c`](https://arbiscan.io/address/0x3d1b38a35233f5ea0f5a5d52784d9aba7559b18c) |
| ERC-20 forwarder | [`0xbb8271de03007c0d117c9380d9705a2f087b1fe2`](https://arbiscan.io/address/0xbb8271de03007c0d117c9380d9705a2f087b1fe2) |

`scripts/anomapay-fork-test.sh` runs a gift through AnomaPay's real GenericCallForwarder on a local fork of Arbitrum
One, called the way AnomaPay's protocol adapter calls it, with the forwarder input built by the page's own code and
encoded by the AnomaPay SDK:

```
ok    one new gift in CharityClaims (#4)
ok    donor of record is PrivateGifts, not a wallet
ok    gift is for the charity
ok    gift amount
ok    gift is waiting for the charity to claim
ok    no USDC left in the shared forwarder
ok    no allowance left in the shared forwarder
ok    a caller other than AnomaPay's adapter is refused
```

AnomaPay isn't offered in every region (its services answer 451), and the page says so to a donor where it isn't.

## Run it

```bash
# Contracts
cd contracts && forge install && forge test

# Site
bun install && bun run dev

# API (needs MongoDB; see server/src/index.ts for the environment it reads)
cd server && bun install && bun run src/index.ts
# End-to-end API tests (uses a throwaway collection prefix)
MONGO_URI=... MONGO_DB=... bun scripts/e2e.ts
```

## License

MIT. See [LICENSE](LICENSE).
