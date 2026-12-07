#!/usr/bin/env python3
"""
registry.py — the per-cause registry the keepers iterate over.

Source of truth = Mongo collection `causes` (read model, written by the registration keeper).
Falls back to keepers/causes.json (local, git-ignored) for dry-runs without Mongo.

Each cause document:
  {
    "causeRef":      "0x..32",        # keccak of the off-chain charity key
    "name":          "Save the Reefs",
    "ownerWallet":   "0x..",          # charity wallet / protocol Safe (holds CauseIPNFT)
    "metadataURI":   "ipfs://..",
    "ipId":          "0x..",          # Story IP Asset (set after registration)
    "licenseTermsId": 1,
    "royaltyVault":  "0x..",          # Story IpRoyaltyVault
    "rtToken":       "0x..",          # Royalty Token (ERC-20) on Story
    "backerShare":   "0x..",          # Polygon CauseRoyaltyShare
    "active":        true
  }
"""
import json
import os

import common

LOCAL = os.path.join(common.HERE, "causes.json")


def load_causes():
    db = common.mongo_db()
    if db is not None:
        docs = list(db["causes"].find({"active": {"$ne": False}}, {"_id": 0}))
        if docs:
            return docs
    if os.path.exists(LOCAL):
        return json.load(open(LOCAL))
    return []


def upsert_cause(cause):
    """Write/merge a cause into the registry (Mongo if available, else local json)."""
    db = common.mongo_db()
    if db is not None:
        db["causes"].update_one({"causeRef": cause["causeRef"]}, {"$set": cause}, upsert=True)
        return
    causes = []
    if os.path.exists(LOCAL):
        causes = json.load(open(LOCAL))
    by_ref = {c["causeRef"]: c for c in causes}
    by_ref[cause["causeRef"]] = {**by_ref.get(cause["causeRef"], {}), **cause}
    json.dump(list(by_ref.values()), open(LOCAL, "w"), indent=2)
