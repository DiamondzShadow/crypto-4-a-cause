#!/usr/bin/env python3
"""
cause_royalty_loop.py — the economic core: get licensing royalties from Story into the
Polygon backer/cause split.

Per registered cause:
  1. CLAIM   — read IpRoyaltyVault.claimableRevenue(claimer, WIP); if >= threshold, claimAllRevenue.
  2. BRIDGE  — convert claimed WIP -> USDC and move it to Polygon (deBridge DLN; same primitive as
               BRMG's buy_ip_debridge.py). Async, so a claim is recorded "pending" and funded once
               the USDC lands.
  3. FUND    — approve + CauseRoyaltyShare.fund(usdc). fund() applies the hybrid capped split
               (backerBps to holders up to recoupCap, remainder to the cause sink). When a cause
               crosses its recoupCap, emit c4c.backer.recouped.

DRY-RUN by default (no claims, no funding; prints the plan).

  python cause_royalty_loop.py            # dry-run
  python cause_royalty_loop.py --execute  # claim + fund (needs CAUSE_KEEPER_KEY w/ FUNDER_ROLE)

NOTE (design, for owner/counsel): a backer's return is the CAPPED dividend stream from fund();
the carved RT held via the bridge is the redemption/exit path (burnAndRelease forfeits future
dividends). Confirm this attribution before mainnet so royalties aren't double-counted.
"""
import argparse

import requests

import abis
import common
import events
from registry import load_causes

WIP = common.env("STORY_WIP", "0x1514000000000000000000000000000000000000")
MIN_CLAIM_WEI = int(common.env("MIN_CLAIM_WEI", str(10**16)))  # 0.01 WIP floor
USDC_POLYGON = common.env("USDC_POLYGON", "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359")  # native USDC
DEBRIDGE_STORY = int(common.env("DEBRIDGE_STORY_ID", "100000013"))  # deBridge internal id for Story
DLN_CREATE_TX = "https://dln.debridge.finance/v1.0/dln/order/create-tx"


def _claim(story, cause, claimer, execute):
    """Claim WIP accrued to the cause's royalty vault. Returns claimed wei (modeled in dry-run)."""
    vault_addr = cause.get("royaltyVault")
    if not vault_addr:
        return 0, {"skip": "no-vault", "cause": cause.get("name")}
    vault = common.contract(story, vault_addr, abis.IP_ROYALTY_VAULT)
    claimable = vault.functions.claimableRevenue(claimer, WIP).call() if claimer else 0
    if claimable < MIN_CLAIM_WEI:
        return claimable, {"skip": "below-min", "claimable": claimable, "cause": cause.get("name")}
    r = common.send_tx(story, vault.functions.claimAllRevenue(claimer, [WIP]),
                       execute=execute, label=f"claim {cause.get('name','?')}")
    if r["ok"] and not r.get("dry_run"):  # never emit real events from a dry-run
        events.publish(events.IP_LICENSED, cause.get("causeRef"), {"claimedWip": claimable})
    return claimable, r


def _bridge_wip_to_usdc(wip_amount, execute):
    """
    Bridge claimed WIP (Story) -> native USDC (Polygon) via deBridge DLN, delivered to the keeper's
    Polygon wallet (pattern: BRMG buy_ip_debridge.py). Async: USDC lands on Polygon later, so this
    only INITIATES the order — `_fund` later funds from the keeper's actual Polygon USDC balance.

    Returns (estimated_usdc_6dp, diag). Dry-run models the USDC out at IP_USD (no order created).
    """
    ip_usd = float(common.env("IP_USD", "0.31"))
    modeled = int((wip_amount / 10**18) * ip_usd * 10**6)
    story = common.story_w3()
    acct = common.keeper_account(story)
    if wip_amount <= 0:
        return 0, {"skip": "nothing-to-bridge"}
    if not execute or acct is None:
        return modeled, {"dry_run": True, "bridge": "deBridge", "modeled_usdc6": modeled}

    recipient = acct.address  # keeper holds USDC on Polygon; _fund spends from its balance
    params = {
        "srcChainId": DEBRIDGE_STORY, "srcChainTokenIn": WIP, "srcChainTokenInAmount": str(wip_amount),
        "dstChainId": 137, "dstChainTokenOut": USDC_POLYGON, "dstChainTokenOutRecipient": recipient,
        "senderAuthorityOnSrcChain": acct.address, "srcChainOrderAuthorityAddress": acct.address,
        "dstChainOrderAuthorityAddress": recipient, "prependOperatingExpenses": "true",
    }
    try:
        d = requests.get(DLN_CREATE_TX, params=params, timeout=40).json()
    except Exception as e:  # noqa: BLE001
        return 0, {"error": "deBridge-api", "detail": str(e)[:160]}
    if "tx" not in d:
        return 0, {"error": "deBridge", "detail": str(d)[:200]}
    tx = d["tx"]
    spender = tx["to"]
    fix_fee = int(d.get("fixFee", "1000000000000000"))
    raw_val = int(tx["value"], 16) if str(tx["value"]).startswith("0x") else int(tx["value"])
    value = fix_fee if raw_val > 10**17 else raw_val  # ERC20-source: native value = fixFee only
    est_usdc = int(d["estimation"]["dstChainTokenOut"]["amount"])

    # approve WIP to the deBridge contract (with a small buffer for prepended opex)
    wip_c = common.contract(story, WIP, abis.ERC20)
    common.send_tx(story, wip_c.functions.approve(spender, int(wip_amount * 1.05)),
                   execute=True, label="approve WIP->deBridge")
    # submit the order on Story (native value = fixFee). Explicit gas — Story RPC times out estimating.
    r = common.send_raw(story, spender, tx["data"], value=value, execute=True, gas=700_000, label="deBridge order")
    return est_usdc, {"orderId": d.get("orderId"), "est_usdc6": est_usdc, "submit": r}


def _fund(poly, cause, keeper, execute):
    """Fund the backer/cause split from USDC ACTUALLY on the keeper's Polygon wallet.

    Decoupled from this run's claim/bridge: cross-chain WIP->USDC is async, so we fund whatever
    USDC has already landed (from prior bridges), never the not-yet-arrived modeled amount.
    """
    share_addr = cause.get("backerShare")
    if not share_addr or not keeper:
        return {"skip": "no-share-or-keeper", "cause": cause.get("name")}
    share = common.contract(poly, share_addr, abis.CAUSE_ROYALTY_SHARE)
    usdc = common.contract(poly, share.functions.usdc().call(), abis.ERC20)
    available = usdc.functions.balanceOf(keeper).call()
    if available <= 0:
        return {"skip": "no-usdc-available", "cause": cause.get("name")}

    before = share.functions.recoupRemaining().call()
    common.send_tx(poly, usdc.functions.approve(share_addr, available), execute=execute, label="approve")
    r = common.send_tx(poly, share.functions.fund(available), execute=execute, label=f"fund {cause.get('name','?')}")
    if r["ok"] and not r.get("dry_run"):
        common.audit("fundings", {"cause": cause.get("causeRef"), "usdc": available})
        events.publish(events.CAUSE_FUNDED, cause.get("causeRef"), {"usdc": available})
        after = share.functions.recoupRemaining().call()
        if before > 0 and after == 0:
            events.publish(events.BACKER_RECOUPED, cause.get("causeRef"), {"recoupCap": share.functions.recoupCap().call()})
    return r


def run(execute=False):
    story = common.story_w3()
    poly = common.polygon_w3()
    acct = common.keeper_account(story)
    claimer = acct.address if acct else None
    results = []
    for cause in load_causes():
        claimed, cr = _claim(story, cause, claimer, execute)
        results.append({"claim": cr})
        # initiate the async WIP->USDC bridge; do NOT fund from its (not-yet-arrived) output
        _, br = _bridge_wip_to_usdc(claimed, execute)
        results.append({"bridge": br})
        # fund from USDC already present on the keeper's Polygon wallet (prior bridges)
        results.append({"fund": _fund(poly, cause, claimer, execute)})
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--execute", action="store_true")
    args = ap.parse_args()
    for r in run(execute=args.execute):
        print(r)


if __name__ == "__main__":
    main()
