# How your donation works (draft)

**Short version beside the amount:** "[Charity] receives 97.5% when it claims your gift, and 2.5% supports the
platform. C4C donations have no platform fee. Blockchain payments are final."

1. **To the charity, never to us.** Crypto 4 A Cause Foundation never holds your donation.
2. **USDC.** Your USDC goes into the CharityClaims contract on Arbitrum One, recorded under the charity's verified
   wallet. Only that wallet can claim it. When the charity claims, it accepts the 2.5% platform fee: the contract
   pays 97.5% to the charity and 2.5% to the platform. Example: a 100 USDC gift pays 97.50 USDC to the charity and
   2.50 USDC to the platform when claimed. The fee is fixed for your gift when you give, and is capped at 5% in the
   contract. A charity with 1,000,000 C4C locked pays 2% instead, so it receives 98%. If the charity doesn't claim
   within a year, you can take your gift back.
3. **C4C.** Sent on Arbitrum One directly to the charity with no platform fee.
4. **Bitcoin.** You send BTC from any Bitcoin wallet or exchange to the address shown for your gift. BOB Gateway,
   an independent service, converts it to USDC or cbBTC (Bitcoin on Base) on Base, whichever the charity has chosen,
   minus its own fees, and delivers it to that charity's donation address. Gateway's fees come out first and are a
   larger share of a small gift: several percent at the minimum of 0.00025 BTC. Our donation contract then sends 97.5% to the charity's verified wallet
   and 2.5% to the platform in one transaction. If the conversion can't complete, Gateway refunds the BTC to the
   refund address you gave, less the Bitcoin network fee. A charity that takes Bitcoin as Bitcoin gives each gift its
   own address in the charity's Bitcoin vault instead: any wallet, exchange or app can pay it, in any amount and with
   no time limit, and the gift stays in Bitcoin. The vault needs two keys to move coins, the charity's and the
   platform's; the platform signs only the charity's claims that pay the 2.5% fee, and after about a year the
   charity can move a gift with its own key alone. Crypto 4 A Cause Foundation never holds your gift.
5. **Recorded and confirmed.** If you are signed in, the donation appears in your history once our server
   confirms it on-chain (usually within a minute).
6. **Receipts and tax.** Your donation history shows the amount (in dollars for USDC),
   the charity and the transaction. The charity issues formal acknowledgments. For US donors, a gift of digital
   assets is generally treated as a gift of property; gifts over $5,000 may need a qualified appraisal. The
   platform fee is not a gift to the charity: it is revenue of Crypto 4 A Cause Foundation, a for-profit
   company (a C corporation), and is not tax-deductible. Ask a tax adviser.
7. **Final.** Blockchain transactions can't be reversed. Check the charity and amount before signing.
