#!/usr/bin/env python3
"""
cause_register.py — onboard an approved (KYB'd) charity as a Story IP Asset.

Per pending charity (proven on the C4C Fund genesis, 2026-06-30):
  1. MINT     — CauseIPNFT.registerCause(keeper, causeRef, metadataURI) on Story. The NFT is
                minted to the KEEPER (protocol custody, soulbound) so the keeper can attach the
                PIL; the charity's payout/identity wallet is recorded as `ownerWallet`.
  2. REGISTER — via the Story SDK (run this keeper from the story-mcp-hub venv, which has it):
                License.register_commercial_remix_pil -> IPAsset.register -> attach_license_terms
                -> mint 1 license token (deploys the IpRoyaltyVault, which lazily appears only on
                first license activity). In Story the IpRoyaltyVault IS the Royalty-Token ERC-20,
                so royaltyVault == rtToken.
  3. LINK     — CauseIPNFT.linkStoryIp(tokenId, ipId, licenseTermsId, royaltyVault, rtToken)
                and linkBackerShare(tokenId, backerShare) when a Polygon CauseRoyaltyShare exists.
  4. RECORD   — upsert the cause into the registry; emit c4c.ip.registered.

Pending charities come from Mongo `charity_approvals` (kyb=true, ip_registered!=true) or a local
keepers/pending.json. DRY-RUN by default.

  python cause_register.py            # dry-run (mint simulated, SDK/link skipped)
  python cause_register.py --execute  # real onboard (needs CAUSE_KEEPER_KEY w/ KEEPER_ROLE + IP gas)

Per-cause overrides on the charity record: `revSharePct` (PIL commercial rev share %, default
COMMERCIAL_REV_SHARE_PCT or 5), `backerShare` (Polygon CauseRoyaltyShare address, if any).
"""
import argparse
import json
import os

from web3 import Web3

import abis
import common
import events
from registry import upsert_cause

WIP = common.env("STORY_WIP", "0x1514000000000000000000000000000000000000")


def _pending():
    db = common.mongo_db()
    if db is not None:
        docs = list(db["charity_approvals"].find({"kyb": True, "ip_registered": {"$ne": True}}, {"_id": 0}))
        if docs:
            return docs
    local = os.path.join(common.HERE, "pending.json")
    return json.load(open(local)) if os.path.exists(local) else []


def _register_ip_and_pil(story_w3, acct, token_id, rev_pct):
    """Register the minted CauseIPNFT token as a Story IP Asset + attach a commercial-remix PIL,
    then materialize its royalty vault. Returns {ipId, licenseTermsId, royaltyVault}.

    Uses the Story SDK (lazy import — only this keeper needs it; run from the story-mcp-hub venv).
    `commercial_rev_share` is a PERCENT 0-100 (the SDK scales it), NOT the 10**6 raw value.
    """
    from story_protocol_python_sdk import StoryClient  # lazy

    client = StoryClient(story_w3, acct, story_w3.eth.chain_id)  # read chain id; don't hardcode 1514
    nft = Web3.to_checksum_address(common.env("CAUSE_IP_NFT", required=True))
    lap = Web3.to_checksum_address(common.env("STORY_ROYALTY_POLICY_LAP", required=True))
    pil = Web3.to_checksum_address(common.env("STORY_PIL_TEMPLATE", required=True))
    rm = common.env("STORY_ROYALTY_MODULE", required=True)
    wip = Web3.to_checksum_address(WIP)

    t = client.License.register_commercial_remix_pil(
        default_minting_fee=0, currency=wip, commercial_rev_share=int(rev_pct), royalty_policy=lap
    )
    terms_raw = t.get("license_terms_id") or t.get("licenseTermsId")
    if terms_raw is None:
        raise RuntimeError(f"register PIL: no license_terms_id in SDK response: {t}")
    terms_id = int(terms_raw)

    r = client.IPAsset.register(nft_contract=nft, token_id=token_id)
    ip_id = r.get("ip_id") or r.get("ipId")
    if not ip_id:
        raise RuntimeError(f"register IP: no ip_id in SDK response: {r}")

    client.License.attach_license_terms(ip_id=ip_id, license_template=pil, license_terms_id=terms_id)

    # IpRoyaltyVault deploys lazily on first license activity — mint one (fee-free) license token.
    client.License.mint_license_tokens(
        licensor_ip_id=ip_id, license_template=pil, license_terms_id=terms_id,
        amount=1, receiver=acct.address, max_minting_fee=0, max_revenue_share=100,
    )
    vault = common.contract(story_w3, rm, abis.ROYALTY_MODULE).functions.ipRoyaltyVaults(ip_id).call()
    if not vault or int(vault, 16) == 0:
        raise RuntimeError(f"royalty vault not deployed for ip {ip_id}")
    return {"ipId": ip_id, "licenseTermsId": terms_id, "royaltyVault": Web3.to_checksum_address(vault)}


def run(execute=False):
    story = common.story_w3()
    nft_addr = common.env("CAUSE_IP_NFT", required=True)
    nft = common.contract(story, nft_addr, abis.CAUSE_IP_NFT)
    acct = common.keeper_account(story)
    default_rev = int(common.env("COMMERCIAL_REV_SHARE_PCT", "5"))
    results = []

    for ch in _pending():
        cause_ref = ch["causeRef"]
        owner = ch.get("ownerWallet")  # charity payout/identity wallet (recorded, not the NFT holder)
        meta = ch.get("metadataURI", "")
        ref_bytes = common.to_bytes32(cause_ref)

        if nft.functions.tokenOfCause(ref_bytes).call() != 0:
            results.append({"skip": "already-minted", "cause": ch.get("name")})
            continue

        # NFT is minted to the KEEPER (so it can attach the PIL); the cause record keeps `ownerWallet`.
        mint_to = acct.address if acct else owner
        r = common.send_tx(story, nft.functions.registerCause(mint_to, ref_bytes, meta),
                           execute=execute, label=f"registerCause {ch.get('name','?')}")
        results.append({"mint": r})
        if not r["ok"]:
            continue
        if not execute or acct is None:
            results.append({"plan": "would register Story IP + PIL + vault + link", "cause": ch.get("name"), "dry_run": True})
            continue

        token_id = nft.functions.tokenOfCause(ref_bytes).call()
        # One cause's SDK/RPC failure must NOT abort the whole batch.
        try:
            ip = _register_ip_and_pil(story, acct, token_id, rev_pct=int(ch.get("revSharePct", default_rev)))
            link = common.send_tx(story, nft.functions.linkStoryIp(
                token_id, ip["ipId"], ip["licenseTermsId"], ip["royaltyVault"], ip["royaltyVault"]),
                execute=True, label="linkStoryIp")
            if not link["ok"]:
                # Don't claim the IP is registered if the on-chain linkage failed.
                results.append({"error": "linkStoryIp-failed", "cause": ch.get("name"), "detail": link})
                continue
            if ch.get("backerShare"):
                common.send_tx(story, nft.functions.linkBackerShare(token_id, ch["backerShare"]),
                               execute=True, label="linkBackerShare")

            cause = {
                "causeRef": cause_ref, "name": ch.get("name"), "ownerWallet": owner, "metadataURI": meta,
                "ipId": ip["ipId"], "licenseTermsId": ip["licenseTermsId"],
                "royaltyVault": ip["royaltyVault"], "rtToken": ip["royaltyVault"],  # Story: vault IS the RT
                "backerShare": ch.get("backerShare"), "active": True,
            }
            upsert_cause(cause)
            events.publish(events.IP_REGISTERED, cause_ref, {"name": ch.get("name"), "ipId": ip["ipId"]})
            common.audit("registrations", cause)
            results.append({"registered": cause})
        except Exception as e:  # noqa: BLE001
            results.append({"error": str(e)[:200], "cause": ch.get("name")})
            continue

    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--execute", action="store_true")
    args = ap.parse_args()
    for r in run(execute=args.execute):
        print(r)


if __name__ == "__main__":
    main()
