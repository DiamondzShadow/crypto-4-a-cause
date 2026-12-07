#!/usr/bin/env python3
"""
cause_endowment.py — push cause royalties into the perpetual endowment, and report NAV.

  • SWEEP — ReserveCauseSink.sweep(): deposit USDC accumulated at the sink into
            StrategicReserve.contribute() (grows principal — "give once, fund forever").
  • NAV   — read totalAssets / principal / distributableYield for the backing metric / surveillance.

Yield deployment (deployToSink into Morpho) and distributeYield (epoch grants) are admin/keeper
ops intentionally left to the operator + governance; this keeper does the routine sweep + reporting.

DRY-RUN by default.
  python cause_endowment.py            # dry-run sweep + NAV
  python cause_endowment.py --execute  # sweep (needs CAUSE_KEEPER_KEY)
"""
import argparse

import abis
import common
import events


def run(execute=False):
    poly = common.polygon_w3()
    results = {}

    sink_addr = common.env("RESERVE_CAUSE_SINK")
    if sink_addr:
        sink = common.contract(poly, sink_addr, abis.RESERVE_CAUSE_SINK)
        asset = common.contract(poly, sink.functions.asset().call(), abis.ERC20)
        pending = asset.functions.balanceOf(sink_addr).call()
        if pending > 0:
            r = common.send_tx(poly, sink.functions.sweep(), execute=execute, label="sweep->reserve")
            results["sweep"] = {**r, "pending": pending}
            if r["ok"] and not r.get("dry_run"):
                common.audit("endowment", {"event": "swept", "amount": pending})
                events.publish(events.ENDOWMENT_SWEPT, sink_addr, {"amount": pending})
        else:
            results["sweep"] = {"skip": "nothing-to-sweep"}

    res_addr = common.env("STRATEGIC_RESERVE")
    if res_addr:
        res = common.contract(poly, res_addr, abis.STRATEGIC_RESERVE)
        nav = {
            "totalAssets": res.functions.totalAssets().call(),
            "principal": res.functions.principal().call(),
            "distributableYield": res.functions.distributableYield().call(),
        }
        results["nav"] = nav
        common.audit("endowment_nav", nav)

    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--execute", action="store_true")
    args = ap.parse_args()
    print(run(execute=args.execute))


if __name__ == "__main__":
    main()
