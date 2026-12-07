#!/usr/bin/env python3
"""
events.py — the C4C Confluent event spine (reuses the BRMG cluster; new c4c.* topics).

Best-effort: a publish failure is logged and swallowed so it never blocks a keeper's on-chain
work. Creds load from ~/.confluent.env (BOOTSTRAP_SERVERS / CONFLUENT_API_KEY / CONFLUENT_API_SECRET).
"""
import json
import os
import time

from common import load_env

load_env("~/.confluent.env")

# Lifecycle topics — one source of truth for the cause-IP loop.
IP_REGISTERED = "c4c.ip.registered"      # CauseIPNFT minted + Story IP Asset linked
IP_LICENSED = "c4c.ip.licensed"          # licensing royalty observed on Story
CAUSE_FUNDED = "c4c.cause.funded"        # fund() ran: backer/cause split recorded
BACKER_RECOUPED = "c4c.backer.recouped"  # a cause hit its recoupCap (tranche flipped to cause-only)
BRIDGE_LOCKED = "c4c.bridge.locked"      # RT locked on Story (SharesLocked)
BRIDGE_MIRRORED = "c4c.bridge.mirrored"  # mirror minted on Polygon (mintMirror)
BRIDGE_RELEASED = "c4c.bridge.released"  # RT released on Story (releaseShares)
ENDOWMENT_SWEPT = "c4c.endowment.swept"  # cause USDC pushed into the reserve corpus

_producer = None


def _get_producer():
    global _producer
    if _producer is not None:
        return _producer
    bootstrap = os.environ.get("BOOTSTRAP_SERVERS")
    if not bootstrap:
        return None
    try:
        from confluent_kafka import Producer

        _producer = Producer({
            "bootstrap.servers": bootstrap,
            "security.protocol": "SASL_SSL",
            "sasl.mechanisms": "PLAIN",
            "sasl.username": os.environ.get("CONFLUENT_API_KEY", ""),
            "sasl.password": os.environ.get("CONFLUENT_API_SECRET", ""),
        })
        return _producer
    except Exception:  # noqa: BLE001
        return None


def publish(topic, key, payload):
    """Emit an event. Returns True if produced, False if Confluent is unconfigured/unavailable."""
    p = _get_producer()
    body = json.dumps({**payload, "_ts": int(time.time())})
    if p is None:
        print(f"[events:dry] {topic} key={key} {body}")
        return False
    try:
        p.produce(topic, key=str(key), value=body)
        p.poll(0)
        p.flush(5)
        return True
    except Exception as e:  # noqa: BLE001
        print(f"[events:error] {topic}: {e}")
        return False
