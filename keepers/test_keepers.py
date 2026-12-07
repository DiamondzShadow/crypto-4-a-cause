#!/usr/bin/env python3
"""
Offline tests for the Phase C keepers — no chain / Temporal / Confluent / Mongo needed.
Validates wiring: imports, web3 v7 API, ledger idempotency, dry-run tx, registry, split math.

  python test_keepers.py
"""
import os
import tempfile

os.environ.pop("MONGO_URI", None)  # force local-json registry path
os.environ.pop("BOOTSTRAP_SERVERS", None)  # force events dry path

import common  # noqa: E402
import events  # noqa: E402
import registry  # noqa: E402
import cause_bridge  # noqa: E402
import cause_royalty_loop as rl  # noqa: E402
import cause_register  # noqa: E402
import cause_endowment  # noqa: E402

PASS = 0


def ok(cond, name):
    global PASS
    assert cond, f"FAIL: {name}"
    PASS += 1
    print(f"  ok  {name}")


# 1. ledger idempotency
common.LEDGER_DIR = tempfile.mkdtemp()
ok(not common.seen("t", "k1"), "ledger: unseen before mark")
common.mark("t", "k1", {"v": 1})
ok(common.seen("t", "k1"), "ledger: seen after mark")
ok(common.load_ledger("t")["k1"]["v"] == 1, "ledger: value persisted")

# 2. events dry path (no Confluent configured) -> False, no crash
ok(events.publish(events.CAUSE_FUNDED, "cause-x", {"usdc": 1}) is False, "events: dry publish returns False")

# 3. registry local-json roundtrip
registry.LOCAL = os.path.join(tempfile.mkdtemp(), "causes.json")
registry.upsert_cause({"causeRef": "0xab", "name": "Reefs", "rtToken": "0x01", "backerShare": "0x02", "active": True})
causes = registry.load_causes()
ok(len(causes) == 1 and causes[0]["name"] == "Reefs", "registry: upsert+load roundtrip")
registry.upsert_cause({"causeRef": "0xab", "ipId": "0x99"})  # merge
ok(registry.load_causes()[0]["ipId"] == "0x99", "registry: merge keeps prior fields")

# 4. dry-run send_tx surfaces ok without broadcasting (web3 v7 path)
class _FakeFn:
    fn_name = "fake"
    def call(self, *_a, **_k):
        return True

res = common.send_tx(object(), _FakeFn(), execute=False, label="fake")
ok(res["dry_run"] and res["ok"], "send_tx: dry-run ok, no broadcast")

# 5. royalty loop WIP->USDC modeling math (1 WIP @ 0.31 -> 0.31 USDC, 6-dp)
os.environ["IP_USD"] = "0.31"
usdc6, meta = rl._bridge_wip_to_usdc(10**18, execute=False)
ok(usdc6 == 310_000, "royalty: WIP->USDC dry modeling (0.31 * 1e6)")
ok(meta["dry_run"], "royalty: bridge dry-run flagged")

# 5b. to_bytes32 canonicalization (Qodo: causeRef must be deterministic bytes32)
b_hex = common.to_bytes32("0x" + "ab" * 32)
ok(len(b_hex) == 32 and b_hex.hex() == "ab" * 32, "to_bytes32: 0x-hex(32) passes through")
b_txt = common.to_bytes32("save-the-reefs")
ok(len(b_txt) == 32, "to_bytes32: text -> 32-byte keccak")
ok(common.to_bytes32("save-the-reefs") == b_txt, "to_bytes32: deterministic for same text")

# 6. modules expose their run/sync entrypoints
ok(callable(cause_bridge.sync), "bridge: sync() present")
ok(callable(rl.run), "royalty: run() present")
ok(callable(cause_register.run), "register: run() present")
ok(callable(cause_endowment.run), "endowment: run() present")

print(f"\n{PASS} checks passed.")
