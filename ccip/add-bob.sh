#!/usr/bin/env bash
# Adds BOB (chain 60808) as C4C's fourth CCIP chain. BOB has CCIP 2.0 lanes to Arbitrum and Base (none to Robinhood).
#
#   ./add-bob.sh            print the plan, send nothing
#   ./add-bob.sh --execute  run it; every step checks the chain first, so a rerun resumes
#
#   1. BOB: CrossChainPoolToken C4C (18 decimals, max 10B, no pre-mint), CCIP admin = BOB Safe
#   2. BOB pool: lanes to Arbitrum and Base; arrival gas 250k into Arbitrum, 130k into Base
#   3. Arbitrum and Base pools (owned by their Safes): add BOB as a remote chain, 130k arrival gas into BOB
#      (measured 78,809 on a BOB fork)
#   4. BOB Safe: register as C4C's CCIP admin on BOB, accept, set the pool
#   5. BOB pool ownership to the BOB Safe
set -euo pipefail
cd "$(dirname "$0")"
EXECUTE=0; [ "${1:-}" = "--execute" ] && EXECUTE=1
OUT=${OUT:-deployments/mainnet.json}
get() { python3 -c "import json; print(json.load(open('$OUT')).get('$1',''))"; }
put() { python3 -c "import json; d=json.load(open('$OUT')); d['$1']='$2'; json.dump(d,open('$OUT','w'),indent=2)"; }
lc() { echo "$1" | tr 'A-F' 'a-f'; }

K=$(sed -n "s/^UNIBLOCK_API_KEY=//p" ~/.c4c-api.env | tr -d "'\"")
ARB_RPC=${ARB_RPC:-"https://api.uniblock.dev/uni/v1/json-rpc?chainId=42161&apiKey=$K"}
BASE_RPC=${BASE_RPC:-"https://api.uniblock.dev/uni/v1/json-rpc?chainId=8453&apiKey=$K"}
BOB_RPC=${BOB_RPC:-"https://api.uniblock.dev/uni/v1/json-rpc?chainId=60808&apiKey=$K"}
DEPLOYER=0xC5D133296E17BA25DF0409a6C31607bf3B78e3e3
C4C=0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D
ARB_SAFE=0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363; BASE_SAFE=0xf0e09Bc074e36086f40787F8A02F1895F429342A; BOB_SAFE=0x928Fc841fC50568D5Dd233A9855014aD2187Ce83
BOB_ROUTER=0x827716e74F769AB7b6bb374A29235d9c2156932C; BOB_RMN=0xe4D8E0A02C61f6DDe95255E702fe1237428673D8
BOB_TAR=0xa57d04119AFf4884F8602213E58d8AaAD18229cb;    BOB_REG=0x55aeb80Aa6Ab34aA83E1F387903F8Bb2Aa9e2F2d
ARB_SEL=4949039107694359620; BASE_SEL=15971525489660198786; BOB_SEL=3849287863852499584
RL="(true,100000000000000000000000000,1157000000000000000000)"
ARB=$(get arb); BASE=$(get base)
[ -n "$ARB" ] && [ -n "$BASE" ] || { echo "run deploy.sh first"; exit 1; }

if [ $EXECUTE = 0 ]; then echo "PLAN (nothing sent). Existing: $(cat $OUT)"; sed -n '5,13p' "$0"; exit 0; fi
set -a; . ~/.v16-deployer.env; set +a; PK="$DEPLOYER_KEY"
send() { local rpc=$1; shift; cast send --private-key "$PK" --rpc-url "$rpc" --json "$@" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['status']=='0x1', d; print('   ok', d['transactionHash'])"; }
safe_exec() { local rpc=$1 safe=$2 to=$3 data=$4
  local sig="0x000000000000000000000000${DEPLOYER:2}000000000000000000000000000000000000000000000000000000000000000001"
  send "$rpc" "$safe" "execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)" \
    "$to" 0 "$data" 0 0 0 0 0x0000000000000000000000000000000000000000 0x0000000000000000000000000000000000000000 "$sig"; }
enc() { cast abi-encode "f(address)" "$1"; }
upd() { echo "($1,[$(enc $2)],$(enc $3),$RL,$RL)"; }
FEE() { echo "($1,($2,64,0,0,0,0,true))"; }
CU='applyChainUpdates(uint64[],(uint64,bytes[],bytes,(bool,uint128,uint128),(bool,uint128,uint128))[])'
FU='applyTokenTransferFeeConfigUpdates((uint64,(uint32,uint32,uint32,uint32,uint16,uint16,bool))[],uint64[])'
supported() { cast call $2 "isSupportedChain(uint64)(bool)" $3 --rpc-url "$1"; }

echo "1. BOB token+pool"
if [ -z "$(get bob)" ]; then
  put bob "$(forge create --broadcast --private-key "$PK" --rpc-url "$BOB_RPC" --json node_modules/@chainlink/contracts-ccip/contracts/pools/CrossChainPoolToken.sol:CrossChainPoolToken \
    --constructor-args "(Crypto 4 A Cause Fund,C4C,10000000000000000000000000000,0,0x0000000000000000000000000000000000000000,18,$BOB_SAFE)" 0x0000000000000000000000000000000000000000 $BOB_RMN $BOB_ROUTER \
    | python3 -c "import json,sys; print(json.load(sys.stdin)['deployedTo'])")"
fi
BOB=$(get bob); echo "   $BOB"

echo "2. BOB lanes"
if [ "$(supported "$BOB_RPC" $BOB $ARB_SEL)" != true ]; then
  send "$BOB_RPC" $BOB "$CU" "[]" "[$(upd $ARB_SEL $ARB $C4C),$(upd $BASE_SEL $BASE $BASE)]"
  send "$BOB_RPC" $BOB "$FU" "[$(FEE $ARB_SEL 250000),$(FEE $BASE_SEL 130000)]" "[]"
fi

echo "3. Arbitrum and Base pools add BOB (through their Safes)"
for row in "$ARB_RPC $ARB_SAFE $ARB" "$BASE_RPC $BASE_SAFE $BASE"; do
  set -- $row
  if [ "$(supported "$1" $3 $BOB_SEL)" != true ]; then
    safe_exec "$1" $2 $3 "$(cast calldata "$CU" "[]" "[$(upd $BOB_SEL $BOB $BOB)]")"
    safe_exec "$1" $2 $3 "$(cast calldata "$FU" "[$(FEE $BOB_SEL 130000)]" "[]")"
  fi
done

echo "4. Register on BOB"
IFS=, read -r admin pending cur <<< "$(cast call $BOB_TAR 'getTokenConfig(address)((address,address,address))' $BOB --rpc-url "$BOB_RPC" | tr -d '() ')"
if [ "$(lc $admin)" != "$(lc $BOB_SAFE)" ]; then
  [ "$(lc $pending)" = "$(lc $BOB_SAFE)" ] || safe_exec "$BOB_RPC" $BOB_SAFE $BOB_REG "$(cast calldata 'registerAdminViaGetCCIPAdmin(address)' $BOB)"
  safe_exec "$BOB_RPC" $BOB_SAFE $BOB_TAR "$(cast calldata 'acceptAdminRole(address)' $BOB)"
fi
[ "$(lc $(cast call $BOB_TAR 'getPool(address)(address)' $BOB --rpc-url "$BOB_RPC"))" = "$(lc $BOB)" ] \
  || safe_exec "$BOB_RPC" $BOB_SAFE $BOB_TAR "$(cast calldata 'setPool(address,address)' $BOB $BOB)"

echo "5. BOB pool ownership"
if [ "$(lc $(cast call $BOB 'owner()(address)' --rpc-url "$BOB_RPC"))" != "$(lc $BOB_SAFE)" ]; then
  send "$BOB_RPC" $BOB "transferOwnership(address)" $BOB_SAFE
  safe_exec "$BOB_RPC" $BOB_SAFE $BOB "$(cast calldata 'acceptOwnership()')"
fi

echo "Verify:"
echo "  BOB TAR pool $(cast call $BOB_TAR 'getPool(address)(address)' $BOB --rpc-url "$BOB_RPC"), owner $(cast call $BOB 'owner()(address)' --rpc-url "$BOB_RPC")"
echo "  Arbitrum pool supports BOB: $(supported "$ARB_RPC" $ARB $BOB_SEL); Base pool supports BOB: $(supported "$BASE_RPC" $BASE $BOB_SEL)"
