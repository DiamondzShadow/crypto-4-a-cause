#!/usr/bin/env bash
# Runs a "pay from AnomaPay" gift through AnomaPay's real GenericCallForwarder on a local fork of Arbitrum One, called
# the way AnomaPay's protocol adapter calls it, and checks the result. Nothing is sent to the real network.
# Needs: anvil + cast (Foundry), bun, and `bun install` in this repo.
set -euo pipefail
cd "$(dirname "$0")/.."
RPC_UPSTREAM="${ARB_RPC:-https://arb1.arbitrum.io/rpc}"
PORT="${PORT:-8549}"; R="http://127.0.0.1:$PORT"
ADAPTER=0xA9aA67D47688DAD3617F769f35565e1d57460Dd7          # AnomaPay protocol adapter (Arbitrum)
FWD=0x3d1b38a35233f5ea0f5a5d52784d9aba7559b18c              # AnomaPay GenericCallForwarder (Arbitrum)
USDC=0xaf88d065e77c8cC2239327C5EDb3A432268e5831
GIFTS=0xF8FdE3050f22C501CA902F838fa6128B256903EC             # PrivateGifts
CLAIMS=$(grep -oE 'CHARITY_CLAIMS = "0x[0-9a-fA-F]{40}"' src/lib/addresses.ts | grep -oE '0x[0-9a-fA-F]{40}')
CHARITY="${CHARITY:-0xbbb20bb4ea0260828e9122c53ca6c7b0a9bcbbf6}"  # C4C test charity
AMOUNT=4950000                                              # 4.95 USDC
RECEIPT=0x$(openssl rand -hex 32)
FUNDER="${FUNDER:-0x47c031236e19d024b42f8AE6780E44A573170703}"  # any USDC holder on Arbitrum (impersonated on the fork)

anvil --fork-url "$RPC_UPSTREAM" --port "$PORT" --silent & ANVIL=$!
trap 'kill $ANVIL 2>/dev/null' EXIT
for _ in $(seq 30); do cast block-number --rpc-url "$R" >/dev/null 2>&1 && break; sleep 1; done

INPUT=$(bun scripts/anomapay-calls.ts "$CHARITY" "$AMOUNT" "$RECEIPT")
LOGIC=$(cast call --rpc-url "$R" "$FWD" "getLogicRef()(bytes32)")
for a in "$ADAPTER" "$FUNDER"; do
  cast rpc --rpc-url "$R" anvil_impersonateAccount "$a" >/dev/null
  cast rpc --rpc-url "$R" anvil_setBalance "$a" 0x56BC75E2D63100000 >/dev/null
done
# Stand-in for the ERC-20 forwarder leg of the AnomaPay transaction: the gift's USDC arrives at the GenericCallForwarder.
cast send --rpc-url "$R" --unlocked --from "$FUNDER" "$USDC" "transfer(address,uint256)" "$FWD" "$AMOUNT" >/dev/null

BEFORE=$(cast call --rpc-url "$R" "$CLAIMS" "giftCount()(uint256)" | cut -d' ' -f1)
cast send --rpc-url "$R" --unlocked --from "$ADAPTER" "$FWD" "forwardCall(bytes32,bytes)" "$LOGIC" "$INPUT" >/dev/null
ID=$(cast call --rpc-url "$R" "$CLAIMS" "giftCount()(uint256)" | cut -d' ' -f1)
read -r DONOR _ FEE STATE GCHARITY GAMOUNT < <(cast call --rpc-url "$R" "$CLAIMS" "gifts(uint256)(address,uint64,uint16,uint8,address,uint96)" "$ID" | awk '{print $1}' | tr '\n' ' '; echo)
LEFT=$(cast call --rpc-url "$R" "$USDC" "balanceOf(address)(uint256)" "$FWD" | cut -d' ' -f1)
ALLOW=$(cast call --rpc-url "$R" "$USDC" "allowance(address,address)(uint256)" "$FWD" "$GIFTS" | cut -d' ' -f1)

ok() { if [ "$1" = "$2" ]; then echo "ok    $3"; else echo "FAIL  $3 (got $1, want $2)"; FAILED=1; fi; }
FAILED=0
ok "$((ID - BEFORE))" 1 "one new gift in CharityClaims (#$ID)"
ok "$(echo "$DONOR" | tr A-F a-f)" "$(echo "$GIFTS" | tr A-F a-f)" "donor of record is PrivateGifts, not a wallet"
ok "$(echo "$GCHARITY" | tr A-F a-f)" "$(echo "$CHARITY" | tr A-F a-f)" "gift is for the charity"
ok "$GAMOUNT" "$AMOUNT" "gift amount"
ok "$STATE" 1 "gift is waiting for the charity to claim"
ok "$LEFT" 0 "no USDC left in the shared forwarder"
ok "$ALLOW" 0 "no allowance left in the shared forwarder"
if cast send --rpc-url "$R" --unlocked --from "$FUNDER" "$FWD" "forwardCall(bytes32,bytes)" "$LOGIC" "$INPUT" >/dev/null 2>&1; then
  echo "FAIL  a caller other than AnomaPay's adapter could forward calls"; FAILED=1
else
  echo "ok    a caller other than AnomaPay's adapter is refused"
fi
exit $FAILED
