#!/usr/bin/env python3
"""
cause_bridge.py — the MESSENGER_ROLE custody keeper that ties Phase A <-> Phase B.

Story 1514 is not on CCIP, so this trusted keeper coordinates the 1:1 RT<->mirror bridge
(same model as BRMG). Two directions, both idempotent (on-chain guard + local ledger):

  Story -> Polygon (mint):  observe CauseShareLocker.SharesLocked(ref, rtToken, amount, ben)
                            -> CauseRoyaltyShare.mintMirror(ref, ben, amount)
  Polygon -> Story (release): observe CauseRoyaltyShare.BurnAndRelease(from, storyRecip, amount)
                            -> CauseShareLocker.releaseShares(rtToken, storyRecip, amount)

DRY-RUN by default. Run:
  python cause_bridge.py            # dry-run one sync
  python cause_bridge.py --execute  # broadcast (needs CAUSE_KEEPER_KEY w/ MESSENGER_ROLE)
"""
import argparse

import abis
import common
import events
from registry import load_causes


def _last_block(ledger, chain, contract, default_from):
    return ledger.get(f"block:{chain}:{contract}", default_from)


def _scan(w3, address, abi, event_name, from_block):
    c = common.contract(w3, address, abi)
    latest = w3.eth.block_number
    if from_block > latest:
        return [], latest
    ev = getattr(c.events, event_name)
    logs = ev().get_logs(from_block=from_block, to_block=latest)
    return logs, latest


def sync(execute=False, lookback=50_000):
    """One bridge pass across all registered causes. Returns a summary list.

    Idempotency uses the SINGLE in-memory `led` dict (persisted once at the end, only when
    execute=True) plus the on-chain guards — never common.mark, which would write to a separate
    on-disk copy and get clobbered by the final save. Block cursors are never advanced past an
    unresolved event, so a failed/unknown lock or burn is retried on the next pass.
    """
    story = common.story_w3()
    poly = common.polygon_w3()
    locker_addr = common.env("CAUSE_SHARE_LOCKER", required=True)
    locker = common.contract(story, locker_addr, abis.CAUSE_SHARE_LOCKER)
    led = common.load_ledger("bridge")

    causes = load_causes()
    rt_to_cause = {c["rtToken"].lower(): c for c in causes if c.get("rtToken")}
    results = []

    # --- Story -> Polygon: mint mirrors for new locks ---
    sfrom = _last_block(led, "story", locker_addr, max(0, story.eth.block_number - lookback))
    locks, slatest = _scan(story, locker_addr, abis.CAUSE_SHARE_LOCKER, "SharesLocked", sfrom)
    story_fail = None  # lowest block of any unresolved lock — cursor must not pass it
    for lg in locks:
        ref = lg["args"]["ref"]; rt = lg["args"]["rtToken"]
        amount = lg["args"]["amount"]; ben = lg["args"]["beneficiary"]; blk = lg["blockNumber"]
        key = f"mint:{ref.hex()}"
        cause = rt_to_cause.get(rt.lower())
        if cause is None or not cause.get("backerShare"):
            results.append({"skip": "unknown-rt-or-no-share", "rt": rt, "ref": ref.hex()})
            story_fail = blk if story_fail is None else min(story_fail, blk)  # retry once mapped
            continue
        share = common.contract(poly, cause["backerShare"], abis.CAUSE_ROYALTY_SHARE)
        if key in led or share.functions.mirrorMinted(ref).call():
            continue  # already mirrored (local ledger or on-chain idempotency)
        r = common.send_tx(poly, share.functions.mintMirror(ref, ben, amount),
                           execute=execute, label=f"mintMirror {cause.get('name','?')}")
        results.append(r)
        if r.get("dry_run"):
            continue
        if r["ok"]:
            led[key] = {"tx": r.get("tx"), "amount": amount}
            common.audit("bridge_events", {"dir": "mint", "cause": cause.get("causeRef"), "ref": ref.hex(), "amount": amount})
            events.publish(events.BRIDGE_MIRRORED, ref.hex(), {"cause": cause.get("causeRef"), "to": ben, "amount": amount})
        else:
            story_fail = blk if story_fail is None else min(story_fail, blk)
    led[f"block:story:{locker_addr}"] = (story_fail - 1) if story_fail is not None else slatest

    # --- Polygon -> Story: release RT for burns ---
    for cause in causes:
        share_addr = cause.get("backerShare")
        rt = cause.get("rtToken")
        if not share_addr or not rt:
            continue
        pfrom = _last_block(led, "polygon", share_addr, max(0, poly.eth.block_number - lookback))
        burns, platest = _scan(poly, share_addr, abis.CAUSE_ROYALTY_SHARE, "BurnAndRelease", pfrom)
        poly_fail = None
        for lg in burns:
            recip = lg["args"]["storyRecipient"]; amount = lg["args"]["amount"]; blk = lg["blockNumber"]
            key = f"release:{lg['transactionHash'].hex()}:{lg['logIndex']}"
            if key in led:
                continue
            r = common.send_tx(story, locker.functions.releaseShares(rt, recip, amount),
                               execute=execute, label=f"releaseShares {cause.get('name','?')}")
            results.append(r)
            if r.get("dry_run"):
                continue
            if r["ok"]:
                led[key] = {"tx": r.get("tx"), "amount": amount}
                common.audit("bridge_events", {"dir": "release", "cause": cause.get("causeRef"), "to": recip, "amount": amount})
                events.publish(events.BRIDGE_RELEASED, key, {"cause": cause.get("causeRef"), "to": recip, "amount": amount})
            else:
                poly_fail = blk if poly_fail is None else min(poly_fail, blk)
        led[f"block:polygon:{share_addr}"] = (poly_fail - 1) if poly_fail is not None else platest

    if execute:  # dry-run never mutates the persisted ledger
        common.save_ledger("bridge", led)
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--execute", action="store_true")
    ap.add_argument("--lookback", type=int, default=50_000)
    args = ap.parse_args()
    for r in sync(execute=args.execute, lookback=args.lookback):
        print(r)


if __name__ == "__main__":
    main()
