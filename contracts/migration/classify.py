import json, os, subprocess, collections
POL=os.environ["POLYGON_RPC_URL"]
d=json.load(open("snapshot.json")); B=d["block"]
def cast(*a):
    r=subprocess.run(["cast",*a,"--rpc-url",POL],capture_output=True,text=True); return r.stdout.strip() if r.returncode==0 else None
IMPL={"0x206a7590626c2e84e3e2fff1f51efe02cd0dcea9":"DODO DPP pool","0x041aba00c57dd47abc37a2931df569a2a2cc57be":"DODO DVM pool"}
STUCK="0xc5cf6533a8ae5714bcd941ee495176da3d74ca8c"
OURS={"0xc5d133296e17ba25df0409a6c31607bf3b78e3e3":"our deployer","0x5e8e1ed698e9176b50c6de1a18e5b3a0db99aa88":"our launch-curve hook","0x67366782805870060151383f4bbff9dab53e5cd6":"Uniswap v4 PoolManager (our launch-curve liquidity)","0xdf46a5083c01c82b2e70ff97e9cf27fc80000851":"our Polygon Safe"}
rows=[]
for h in d["holders"]:
    a=h["address"]; code=cast("code",a,"--block",str(B)) or "0x"
    kind="wallet"; note=""
    if code!="0x" and not code.startswith("0xef0100"):
        kind="contract"
        if code.startswith("0x363d3d373d3d3d363d73") and len(code)==92:
            impl="0x"+code[22:62]; note=IMPL.get(impl, f"clone of {impl}")
        elif "a619486e" in code and len(code)<400: note="Safe proxy"
        else: note=f"contract ({(len(code)-2)//2} bytes)"
    elif code.startswith("0xef0100"): note="wallet with a delegation (EIP-7702)"
    if a==STUCK: kind="stuck"; note="stuck 2-of-2 Safe"
    if a in OURS: note=OURS[a]+("" if kind=="wallet" else " (contract)")
    rows.append({**h,"kind":kind,"note":note})
json.dump({**d,"holders":rows}, open("classified.json","w"), indent=1)
tot=int(d["totalSupply"]); g=collections.defaultdict(lambda:[0,0])
for r in rows:
    k = "stuck Safe" if r["kind"]=="stuck" else "wallets" if r["kind"]=="wallet" else r["note"].split(" (")[0] if r["note"].startswith(("DODO","Safe proxy","our","Uniswap")) else "other contracts"
    g[k][0]+=1; g[k][1]+=int(r["raw"])
for k,(n,v) in sorted(g.items(), key=lambda x:-x[1][1]): print(f"{k:55} {n:4}  {v/1e18:>18,.2f}  {100*v/tot:6.2f}%")
print("--- DODO DPP pools and who controls them")
for r in rows:
    if r["note"]=="DODO DPP pool":
        own=cast("call",r["address"],"_OWNER_()(address)"); own2=cast("call",own,"_OWNER_()(address)") if own else None
        print(r["address"], f'{int(r["raw"])/1e18:,.2f}', "admin", own, "admin owner", own2)
print("--- other contracts above 1M")
for r in rows:
    if r["kind"]=="contract" and not r["note"].startswith(("DODO","our","Uniswap")) and int(r["raw"])>1e24: print(r["address"], f'{int(r["raw"])/1e18:,.2f}', r["note"])
