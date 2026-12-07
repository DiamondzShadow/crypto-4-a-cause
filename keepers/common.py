#!/usr/bin/env python3
"""
common.py — shared plumbing for the C4C Phase C keepers.

Mirrors the BRMG keeper conventions (web3.py + dotfile env + DRY-RUN default + JSON-ledger
idempotency). Nothing here is C4C-policy-specific; the per-keeper modules import these.

Two chains are in play:
  • Story L1 (1514) — IP Assets, PIL, Royalty Module, RT custody (CauseIPNFT, CauseShareLocker).
  • Polygon (137)   — backer shares + USDC payout + endowment (CauseRoyaltyShare, reserve).

Keepers DEFAULT TO DRY-RUN: send_tx only broadcasts when execute=True AND CAUSE_KEEPER_KEY is set.
"""
import json
import os
import time

from web3 import Web3

try:
    from web3.middleware import ExtraDataToPOAMiddleware  # web3 v7
except ImportError:  # web3 v6
    from web3.middleware import geth_poa_middleware as ExtraDataToPOAMiddleware

HERE = os.path.dirname(os.path.abspath(__file__))
LEDGER_DIR = os.path.join(HERE, "ledgers")


def load_env(path="~/.c4c-keepers.env"):
    """Load KEY=VALUE pairs from a dotfile into os.environ (setdefault, never clobbers)."""
    path = os.path.expanduser(path)
    if not os.path.exists(path):
        return
    with open(path) as fh:
        for line in fh:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip())


load_env()


def env(name, default=None, required=False):
    v = os.environ.get(name, default)
    if required and not v:
        raise SystemExit(f"missing required env: {name}")
    return v


# --- web3 providers --------------------------------------------------------

def _w3(rpc_url):
    w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 30}))
    # Story and Polygon are POA-style; inject the middleware so block parsing works.
    w3.middleware_onion.inject(ExtraDataToPOAMiddleware, layer=0)
    return w3


def story_w3():
    return _w3(env("STORY_RPC_URL", "https://mainnet.storyrpc.io"))


def polygon_w3():
    return _w3(env("POLYGON_RPC_URL", "https://polygon-rpc.com"))


def keeper_account(w3):
    """Return the keeper's LocalAccount, or None if no key configured (dry-run only)."""
    key = env("CAUSE_KEEPER_KEY")
    if not key:
        return None
    return w3.eth.account.from_key(key)


def contract(w3, address, abi):
    return w3.eth.contract(address=Web3.to_checksum_address(address), abi=abi)


def to_bytes32(value):
    """Canonical bytes32: a 0x-hex(32) string passes through; anything else -> keccak(text).
    Avoids the ambiguity of UTF-8-encoding a ref into a wrong-length / non-deterministic value."""
    if isinstance(value, (bytes, bytearray)):
        return bytes(value).rjust(32, b"\x00")
    if isinstance(value, str) and value.startswith("0x") and len(value) == 66:
        return bytes.fromhex(value[2:])
    return bytes(Web3.keccak(text=str(value)))


# --- transaction sending (dry-run aware) -----------------------------------

def send_tx(w3, fn, *, execute=False, value=0, gas_bump=1.2, label=""):
    """
    Build/sign/send a contract function call. Returns a result dict.

    DRY-RUN (execute=False or no key): eth_call to surface reverts, then return a planned tx.
    EXECUTE: sign with CAUSE_KEEPER_KEY, broadcast, wait for the receipt.
    """
    acct = keeper_account(w3)
    desc = label or getattr(fn, "fn_name", "tx")
    if not execute or acct is None:
        # Simulate so a revert shows up even in dry-run.
        try:
            fn.call({"from": acct.address if acct else "0x000000000000000000000000000000000000dEaD"})
            return {"dry_run": True, "ok": True, "label": desc}
        except Exception as e:  # noqa: BLE001 — surface any revert reason
            return {"dry_run": True, "ok": False, "label": desc, "error": str(e)}

    # A failing build/estimate/broadcast must not crash the whole keeper run — return a
    # failed result so other causes still get processed.
    try:
        tx = fn.build_transaction({
            "from": acct.address,
            "nonce": w3.eth.get_transaction_count(acct.address),
            "value": value,
            "chainId": w3.eth.chain_id,
            "gasPrice": int(w3.eth.gas_price * 1.15),  # explicit fee (works on Story + Polygon)
        })
        tx["gas"] = int(w3.eth.estimate_gas(tx) * gas_bump)
        signed = acct.sign_transaction(tx)
        txh = w3.eth.send_raw_transaction(signed.raw_transaction)
        rcpt = w3.eth.wait_for_transaction_receipt(txh, timeout=180)
        return {"dry_run": False, "ok": rcpt.status == 1, "label": desc, "tx": txh.hex(), "block": rcpt.blockNumber}
    except Exception as e:  # noqa: BLE001
        return {"dry_run": False, "ok": False, "label": desc, "error": str(e)}


def send_raw(w3, to, data, value=0, *, execute=False, gas=None, label=""):
    """Send a raw calldata tx (e.g. a deBridge order). Like send_tx but for arbitrary
    to/data (no contract-function object). DRY-RUN unless execute=True with a key.
    Pass an explicit `gas` to skip estimate_gas (Story RPC times out estimating big txs)."""
    acct = keeper_account(w3)
    if not execute or acct is None:
        return {"dry_run": True, "ok": True, "label": label}
    try:
        tx = {
            "from": acct.address, "to": Web3.to_checksum_address(to), "data": data, "value": value,
            "nonce": w3.eth.get_transaction_count(acct.address), "chainId": w3.eth.chain_id,
            "gasPrice": int(w3.eth.gas_price * 1.15),
        }
        tx["gas"] = gas or int(w3.eth.estimate_gas(tx) * 1.3)
        signed = acct.sign_transaction(tx)
        txh = w3.eth.send_raw_transaction(signed.raw_transaction)
        rcpt = w3.eth.wait_for_transaction_receipt(txh, timeout=180)
        return {"dry_run": False, "ok": rcpt.status == 1, "label": label, "tx": txh.hex()}
    except Exception as e:  # noqa: BLE001
        return {"dry_run": False, "ok": False, "label": label, "error": str(e)}


# --- idempotency ledger (per-keeper JSON, like BRMG) ------------------------

def _ledger_path(name):
    os.makedirs(LEDGER_DIR, exist_ok=True)
    return os.path.join(LEDGER_DIR, f"{name}.json")


def load_ledger(name):
    p = _ledger_path(name)
    return json.load(open(p)) if os.path.exists(p) else {}


def save_ledger(name, data):
    json.dump(data, open(_ledger_path(name), "w"), indent=2, sort_keys=True)


def seen(name, key):
    return key in load_ledger(name)


def mark(name, key, value=None):
    d = load_ledger(name)
    d[key] = value if value is not None else {"ts": int(time.time())}
    save_ledger(name, d)


# --- Mongo (append-only audit + read models) -------------------------------

def mongo_db():
    """Return the C4C Mongo DB, or None if MONGO_URI is unset (keeper still runs/dry-runs)."""
    uri = env("MONGO_URI")
    if not uri:
        return None
    from pymongo import MongoClient

    return MongoClient(uri)[env("C4C_MONGO_DB", "c4c")]


def audit(collection, doc):
    """Append-only audit write; best-effort (never crash the keeper on a logging failure)."""
    db = mongo_db()
    if db is None:
        return
    try:
        doc = {**doc, "_ts": int(time.time())}
        db[collection].insert_one(doc)
    except Exception:  # noqa: BLE001
        pass
