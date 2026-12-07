#!/usr/bin/env bash
# C4C on Chainlink CCIP 2.0: Arbitrum (home, existing C4C) <-> Base <-> Robinhood Chain.
#
#   ./deploy.sh            print the plan, send nothing
#   ./deploy.sh --execute  deploy and configure on mainnet
#
# Steps (each is skipped if its result already exists in deployments/mainnet.json, so a rerun resumes):
#   1. Base:     CrossChainPoolToken "Crypto 4 A Cause Fund" / C4C, 18 decimals, max 10B, no pre-mint, CCIP admin = Base Safe
#   2. RH:       same, CCIP admin = RH Safe
#   3. Arbitrum: BurnMintTokenPool for the existing C4C
#   4. Each pool: lanes to the other two chains (100M C4C buckets, ~100M/day), arrival gas budgets
#      (Arbitrum 250k: measured 173,090 worst case for a delegated holder; Base/RH 130k: measured 78,809 / 74,328)
#   5. Arbitrum Safe: grant the pool MINTER_ROLE, register as C4C's CCIP admin, accept, set pool
#      Base / RH Safes: register as CCIP admin (getCCIPAdmin), accept, set pool
#   6. Pool ownership moves from the deployer to each chain's Safe (two-step; the Safe accepts)
set -euo pipefail
cd "$(dirname "$0")"
EXECUTE=0; [ "${1:-}" = "--execute" ] && EXECUTE=1
OUT=${OUT:-deployments/mainnet.json}; [ -f "$OUT" ] || echo '{}' > "$OUT"
get() { python3 -c "import json,sys; print(json.load(open('$OUT')).get('$1',''))"; }
put() { python3 -c "import json; d=json.load(open('$OUT')); d['$1']='$2'; json.dump(d,open('$OUT','w'),indent=2)"; }

K=$(sed -n "s/^UNIBLOCK_API_KEY=//p" ~/.c4c-api.env | tr -d "'\"")
ARB_RPC=${ARB_RPC:-"https://api.uniblock.dev/uni/v1/json-rpc?chainId=42161&apiKey=$K"}
BASE_RPC=${BASE_RPC:-"https://api.uniblock.dev/uni/v1/json-rpc?chainId=8453&apiKey=$K"}
RH_RPC=${RH_RPC:-"https://rpc.mainnet.chain.robinhood.com"}
DEPLOYER=0xC5D133296E17BA25DF0409a6C31607bf3B78e3e3

C4C=0x3687daCD1b70447Aa4fD9073cF2F4E3cD1aA335D
ARB_SAFE=0x18b2b2ce7d05Bfe0883Ff874ba0C536A89D07363; BASE_SAFE=0xf0e09Bc074e36086f40787F8A02F1895F429342A; RH_SAFE=0x6A9edB61177cD3fEc4D7Ff4FA096527C6f168f35
ARB_ROUTER=0x141fa059441E0ca23ce184B6A78bafD2A517DdE8; ARB_RMN=0xC311a21e6fEf769344EB1515588B9d535662a145
ARB_TAR=0x39AE1032cF4B334a1Ed41cdD0833bdD7c7E7751E;    ARB_REG=0x1f1df9f7fc939E71819F766978d8F900B816761b
BASE_ROUTER=0x881e3A65B4d4a04dD529061dd0071cf975F58bCD; BASE_RMN=0xC842c69d54F83170C42C4d556B4F6B2ca53Dd3E8
BASE_TAR=0x6f6C373d09C07425BaAE72317863d7F6bb731e37;    BASE_REG=0xAFEd606Bd2CAb6983fC6F10167c98aaC2173D77f
RH_ROUTER=0x06fC836cf9839B1cd891C440A0a45242DA6Ae1c9;   RH_RMN=0xe8464c353210Cc398A45dB2454FBc5BCd25fFf20
RH_TAR=0x1912C3cFafE8A76A32a92861d815aC2837F237Ca;      RH_REG=0x3237c0D7B58BEc8Dc17F00103B784Bd6678f789E
ARB_SEL=4949039107694359620; BASE_SEL=15971525489660198786; RH_SEL=6180753054346818345
RL="(true,100000000000000000000000000,1157000000000000000000)" # 100M C4C bucket, ~100M/day

if [ $EXECUTE = 0 ]; then
  echo "PLAN (nothing sent). Existing: $(cat $OUT)"; sed -n '6,16p' "$0"; exit 0
fi
set -a; . ~/.v16-deployer.env; set +a
PK="$DEPLOYER_KEY"

send() { # rpc to sig args...
  local rpc=$1; shift
  cast send --private-key "$PK" --rpc-url "$rpc" --json "$@" | python3 -c "import json,sys; d=json.load(sys.stdin); assert d['status']=='0x1', d; print('   ok', d['transactionHash'])"
}
# Safe 1.5 / 1.4 execTransaction signed by the deployer as an owner (pre-validated signature: r = owner, s = 0, v = 1).
safe_exec() { # rpc safe to calldata
  local rpc=$1 safe=$2 to=$3 data=$4
  local sig="0x000000000000000000000000${DEPLOYER:2}000000000000000000000000000000000000000000000000000000000000000001"
  send "$rpc" "$safe" "execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)" \
    "$to" 0 "$data" 0 0 0 0 0x0000000000000000000000000000000000000000 0x0000000000000000000000000000000000000000 "$sig"
}
create() { # rpc contract args...
  local rpc=$1 c=$2; shift 2
  forge create --broadcast --private-key "$PK" --rpc-url "$rpc" --json "$c" --constructor-args "$@" | python3 -c "import json,sys; print(json.load(sys.stdin)['deployedTo'])"
}
TOKEN_ARGS() { echo "(Crypto 4 A Cause Fund,C4C,10000000000000000000000000000,0,0x0000000000000000000000000000000000000000,18,$1)"; }

echo "1. Base token+pool";     [ -n "$(get base)" ] || put base "$(create "$BASE_RPC" node_modules/@chainlink/contracts-ccip/contracts/pools/CrossChainPoolToken.sol:CrossChainPoolToken "$(TOKEN_ARGS $BASE_SAFE)" 0x0000000000000000000000000000000000000000 $BASE_RMN $BASE_ROUTER)"; echo "   $(get base)"
echo "2. RH token+pool";       [ -n "$(get rh)" ]   || put rh   "$(create "$RH_RPC"   node_modules/@chainlink/contracts-ccip/contracts/pools/CrossChainPoolToken.sol:CrossChainPoolToken "$(TOKEN_ARGS $RH_SAFE)" 0x0000000000000000000000000000000000000000 $RH_RMN $RH_ROUTER)"; echo "   $(get rh)"
echo "3. Arbitrum pool";       [ -n "$(get arb)" ]  || put arb  "$(create "$ARB_RPC"  node_modules/@chainlink/contracts-ccip/contracts/pools/BurnMintTokenPool.sol:BurnMintTokenPool $C4C 18 0x0000000000000000000000000000000000000000 $ARB_RMN $ARB_ROUTER)"; echo "   $(get arb)"
BASE=$(get base); RH=$(get rh); ARB=$(get arb)
enc() { cast abi-encode "f(address)" "$1"; }
upd() { echo "($1,[$(enc $2)],$(enc $3),$RL,$RL)"; }
FEE() { echo "($1,($2,64,0,0,0,0,true))"; }
CU='applyChainUpdates(uint64[],(uint64,bytes[],bytes,(bool,uint128,uint128),(bool,uint128,uint128))[])'
FU='applyTokenTransferFeeConfigUpdates((uint64,(uint32,uint32,uint32,uint32,uint16,uint16,bool))[],uint64[])'

echo "4. Lanes and arrival gas"
if [ "$(get lanes)" != done ]; then
  send "$ARB_RPC"  $ARB  "$CU" "[]" "[$(upd $BASE_SEL $BASE $BASE),$(upd $RH_SEL $RH $RH)]"
  send "$ARB_RPC"  $ARB  "$FU" "[$(FEE $BASE_SEL 130000),$(FEE $RH_SEL 130000)]" "[]"
  send "$BASE_RPC" $BASE "$CU" "[]" "[$(upd $ARB_SEL $ARB $C4C),$(upd $RH_SEL $RH $RH)]"
  send "$BASE_RPC" $BASE "$FU" "[$(FEE $ARB_SEL 250000),$(FEE $RH_SEL 130000)]" "[]"
  send "$RH_RPC"   $RH   "$CU" "[]" "[$(upd $ARB_SEL $ARB $C4C),$(upd $BASE_SEL $BASE $BASE)]"
  send "$RH_RPC"   $RH   "$FU" "[$(FEE $ARB_SEL 250000),$(FEE $BASE_SEL 130000)]" "[]"
  put lanes done
fi

echo "5. Registration through the Safes (each action checks the chain first, so a rerun resumes)"
cfg() { cast call $2 'getTokenConfig(address)((address,address,address))' $3 --rpc-url "$1" | tr -d '() ' ; } # admin,pending,pool
lc() { echo "$1" | tr 'A-F' 'a-f'; }
if [ "$(get registered)" != done ]; then
  MINTER=$(cast call $C4C "MINTER_ROLE()(bytes32)" --rpc-url "$ARB_RPC")
  [ "$(cast call $C4C 'hasRole(bytes32,address)(bool)' $MINTER $ARB --rpc-url "$ARB_RPC")" = true ] \
    || safe_exec "$ARB_RPC" $ARB_SAFE $C4C "$(cast calldata 'grantRole(bytes32,address)' $MINTER $ARB)"
  for row in "$ARB_RPC $ARB_SAFE $ARB_REG $ARB_TAR $C4C $ARB acl" "$BASE_RPC $BASE_SAFE $BASE_REG $BASE_TAR $BASE $BASE ccip" "$RH_RPC $RH_SAFE $RH_REG $RH_TAR $RH $RH ccip"; do
    set -- $row; rpc=$1 safe=$2 reg=$3 tar=$4 token=$5 pool=$6 how=$7
    IFS=, read -r admin pending cur <<< "$(cfg "$rpc" $tar $token)"
    if [ "$(lc $admin)" != "$(lc $safe)" ]; then
      if [ "$(lc $pending)" != "$(lc $safe)" ]; then
        [ $how = acl ] && fn='registerAccessControlDefaultAdmin(address)' || fn='registerAdminViaGetCCIPAdmin(address)'
        safe_exec "$rpc" $safe $reg "$(cast calldata "$fn" $token)"
      fi
      safe_exec "$rpc" $safe $tar "$(cast calldata 'acceptAdminRole(address)' $token)"
    fi
    IFS=, read -r admin pending cur <<< "$(cfg "$rpc" $tar $token)"
    [ "$(lc $cur)" = "$(lc $pool)" ] || safe_exec "$rpc" $safe $tar "$(cast calldata 'setPool(address,address)' $token $pool)"
    echo "   $token -> pool $(cfg "$rpc" $tar $token | cut -d, -f3)"
  done
  put registered done
fi

echo "6. Pool ownership to the Safes"
if [ "$(get owned)" != done ]; then
  for row in "$ARB_RPC $ARB_SAFE $ARB" "$BASE_RPC $BASE_SAFE $BASE" "$RH_RPC $RH_SAFE $RH"; do
    set -- $row
    [ "$(lc $(cast call $3 'owner()(address)' --rpc-url "$1"))" = "$(lc $2)" ] && continue
    send "$1" $3 "transferOwnership(address)" $2
    safe_exec "$1" $2 $3 "$(cast calldata 'acceptOwnership()')"
  done
  put owned done
fi

echo "Verify:"
echo "  Arbitrum TAR pool: $(cast call $ARB_TAR 'getPool(address)(address)' $C4C --rpc-url "$ARB_RPC")  owner $(cast call $ARB 'owner()(address)' --rpc-url "$ARB_RPC")"
echo "  Base     TAR pool: $(cast call $BASE_TAR 'getPool(address)(address)' $BASE --rpc-url "$BASE_RPC")  owner $(cast call $BASE 'owner()(address)' --rpc-url "$BASE_RPC")"
echo "  RH       TAR pool: $(cast call $RH_TAR 'getPool(address)(address)' $RH --rpc-url "$RH_RPC")  owner $(cast call $RH 'owner()(address)' --rpc-url "$RH_RPC")"
