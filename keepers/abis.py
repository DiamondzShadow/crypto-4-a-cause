#!/usr/bin/env python3
"""
abis.py — minimal ABIs (only the functions/events the keepers use), inline like BRMG's
pay_royalties.py. Kept in sync with contracts/src/*.sol.
"""
import json

ERC20 = json.loads("""[
 {"inputs":[{"name":"o","type":"address"}],"name":"balanceOf","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"},
 {"inputs":[{"name":"s","type":"address"},{"name":"a","type":"uint256"}],"name":"approve","outputs":[{"type":"bool"}],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[],"name":"decimals","outputs":[{"type":"uint8"}],"stateMutability":"view","type":"function"}
]""")

# --- Story L1 ---
CAUSE_SHARE_LOCKER = json.loads("""[
 {"anonymous":false,"inputs":[{"indexed":true,"name":"ref","type":"bytes32"},{"indexed":true,"name":"rtToken","type":"address"},{"indexed":false,"name":"amount","type":"uint256"},{"indexed":true,"name":"beneficiary","type":"address"}],"name":"SharesLocked","type":"event"},
 {"anonymous":false,"inputs":[{"indexed":true,"name":"rtToken","type":"address"},{"indexed":true,"name":"to","type":"address"},{"indexed":false,"name":"amount","type":"uint256"}],"name":"SharesReleased","type":"event"},
 {"inputs":[{"name":"rtToken","type":"address"},{"name":"to","type":"address"},{"name":"amount","type":"uint256"}],"name":"releaseShares","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"rtToken","type":"address"}],"name":"lockedOf","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"}
]""")

CAUSE_IP_NFT = json.loads("""[
 {"inputs":[{"name":"owner","type":"address"},{"name":"causeRef","type":"bytes32"},{"name":"metadataURI","type":"string"}],"name":"registerCause","outputs":[{"name":"tokenId","type":"uint256"}],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"tokenId","type":"uint256"},{"name":"ipId","type":"address"},{"name":"licenseTermsId","type":"uint256"},{"name":"royaltyVault","type":"address"},{"name":"rtToken","type":"address"}],"name":"linkStoryIp","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"tokenId","type":"uint256"},{"name":"backerShare","type":"address"}],"name":"linkBackerShare","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"causeRef","type":"bytes32"}],"name":"tokenOfCause","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"}
]""")

# --- Polygon ---
CAUSE_ROYALTY_SHARE = json.loads("""[
 {"inputs":[{"name":"ref","type":"bytes32"},{"name":"to","type":"address"},{"name":"amount","type":"uint256"}],"name":"mintMirror","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"amount","type":"uint256"}],"name":"fund","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"ref","type":"bytes32"}],"name":"mirrorMinted","outputs":[{"type":"bool"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"recoupRemaining","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"recoupPaid","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"recoupCap","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"usdc","outputs":[{"type":"address"}],"stateMutability":"view","type":"function"},
 {"anonymous":false,"inputs":[{"indexed":false,"name":"amount","type":"uint256"},{"indexed":false,"name":"backerCut","type":"uint256"},{"indexed":false,"name":"causeCut","type":"uint256"}],"name":"Funded","type":"event"},
 {"anonymous":false,"inputs":[{"indexed":true,"name":"from","type":"address"},{"indexed":true,"name":"storyRecipient","type":"address"},{"indexed":false,"name":"amount","type":"uint256"}],"name":"BurnAndRelease","type":"event"}
]""")

RESERVE_CAUSE_SINK = json.loads("""[
 {"inputs":[],"name":"sweep","outputs":[{"name":"amount","type":"uint256"}],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[],"name":"asset","outputs":[{"type":"address"}],"stateMutability":"view","type":"function"}
]""")

STRATEGIC_RESERVE = json.loads("""[
 {"inputs":[{"name":"amount","type":"uint256"}],"name":"contribute","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"sink","type":"address"},{"name":"amount","type":"uint256"}],"name":"deployToSink","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[{"name":"to","type":"address"},{"name":"amount","type":"uint256"}],"name":"distributeYield","outputs":[],"stateMutability":"nonpayable","type":"function"},
 {"inputs":[],"name":"totalAssets","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"principal","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"},
 {"inputs":[],"name":"distributableYield","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"}
]""")

# --- Story protocol periphery (claim + register) ---
IP_ROYALTY_VAULT = json.loads("""[
 {"inputs":[{"name":"claimer","type":"address"},{"name":"token","type":"address"}],"name":"claimableRevenue","outputs":[{"type":"uint256"}],"stateMutability":"view","type":"function"},
 {"inputs":[{"name":"claimer","type":"address"},{"name":"currencyTokens","type":"address[]"}],"name":"claimAllRevenue","outputs":[{"type":"uint256[]"}],"stateMutability":"nonpayable","type":"function"}
]""")

ROYALTY_MODULE = json.loads("""[
 {"inputs":[{"name":"ipId","type":"address"}],"name":"ipRoyaltyVaults","outputs":[{"type":"address"}],"stateMutability":"view","type":"function"}
]""")
