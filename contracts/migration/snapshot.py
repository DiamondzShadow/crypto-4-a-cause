# Rebuild old C4C balances on Polygon from Transfer logs, at a fixed block. Read-only.
import json, os, sys, time, urllib.request
RPC=os.environ["POLYGON_RPC_URL"]  # e.g. the Uniblock JSON-RPC URL for chain 137
T="0x8Fd0195469b51a935dC3C48617ced6B400E38C9C"
TOPIC="0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef"
def rpc(method, params):
    for attempt in range(6):
        try:
            req=urllib.request.Request(RPC, data=json.dumps({"jsonrpc":"2.0","id":1,"method":method,"params":params}).encode(), headers={"content-type":"application/json"})
            d=json.load(urllib.request.urlopen(req, timeout=60))
            if "error" in d: raise RuntimeError(d["error"])
            return d["result"]
        except Exception as e:
            if attempt==5: raise
            time.sleep(1.5*(attempt+1))
END=int(sys.argv[1]) if len(sys.argv)>1 else int(rpc("eth_blockNumber",[]),16)-200
lo,hi=30_000_000,END
while lo<hi:
    mid=(lo+hi)//2
    if rpc("eth_getCode",[T,hex(mid)]) in ("0x",None): lo=mid+1
    else: hi=mid
START=lo
print("deployed at block", START, "snapshot block", END, flush=True)
bal={}; n=0; STEP=150_000; b=START
while b<=END:
    e=min(b+STEP-1, END)
    logs=rpc("eth_getLogs",[{"address":T,"topics":[TOPIC],"fromBlock":hex(b),"toBlock":hex(e)}])
    for l in logs:
        f="0x"+l["topics"][1][26:]; t="0x"+l["topics"][2][26:]; v=int(l["data"],16)
        bal[f]=bal.get(f,0)-v; bal[t]=bal.get(t,0)+v; n+=1
    b=e+1
ZERO="0x"+"0"*40
minted=-bal.pop(ZERO,0)
holders={a:v for a,v in bal.items() if v!=0}
assert all(v>0 for v in holders.values()), "negative balance"
supply=int(rpc("eth_call",[{"to":T,"data":"0x18160ddd"},hex(END)]),16)
print("transfers", n, "holders", len(holders), "sum", sum(holders.values()), "totalSupply@block", supply, "match", sum(holders.values())==supply and minted==supply, flush=True)
out=[]
for a,v in sorted(holders.items(), key=lambda x:-x[1]):
    code=rpc("eth_getCode",[a,hex(END)])
    out.append({"address":a,"raw":str(v),"contract":code not in ("0x",None),"codeBytes":(len(code)-2)//2})
json.dump({"token":T,"chainId":137,"block":END,"totalSupply":str(supply),"holders":out}, open("snapshot.json","w"), indent=1)
print("written snapshot.json")
