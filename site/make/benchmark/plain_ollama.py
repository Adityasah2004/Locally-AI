"""Ollama, with the same model file and nothing added: what a plain chat window gives you."""
import json,os,subprocess,time,urllib.request,sys
S=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,S); from score import right
O=os.path.expanduser("~/.cache/lai-bench"); M=os.path.expanduser("~/AI/models/chat-qwen3-4b/Qwen3-4B-abliterated.Q4_K_M.gguf"); P="127.0.0.1:44334"
env={**os.environ,"OLLAMA_HOST":P,"OLLAMA_MODELS":O+"/store","OLLAMA_NOPRUNE":"1","HOME":O+"/home","OLLAMA_CONTEXT_LENGTH":"8192"}; os.makedirs(O+"/home",exist_ok=True)
sv=subprocess.Popen([O+"/ollama/bin/ollama","serve"],env=env,stdout=open(S+"/ollama.log","w"),stderr=subprocess.STDOUT)
def call(path,d,t=300): return json.load(urllib.request.urlopen(urllib.request.Request(f"http://{P}{path}",json.dumps(d).encode(),{"Content-Type":"application/json"}),timeout=t))
try:
    for _ in range(80):
        try: urllib.request.urlopen(f"http://{P}/api/version",timeout=1); break
        except OSError: time.sleep(.25)
    if not os.path.exists(O+"/made"):
        open(O+"/Modelfile","w").write(f"FROM {M}\n"); print(subprocess.run([O+"/ollama/bin/ollama","create","same","-f",O+"/Modelfile"],env=env,capture_output=True,text=True).stderr[-200:]); open(O+"/made","w").write("1")
    print(json.dumps(call("/api/show",{"model":"same"}).get("capabilities")))
    mode=sys.argv[1]
    if mode=="speed":
        for i in range(4):
            r=call("/api/chat",{"model":"same","stream":False,"think":False,"options":{"num_predict":300,"temperature":0,"num_ctx":8192},"messages":[{"role":"user","content":f"Write a long story about a lighthouse keeper. Version {i}."}]}); print("speed",i,round(r["eval_count"]/r["eval_duration"]*1e9,1),"tok/s",r["eval_count"],flush=True)
        print(subprocess.run([O+"/ollama/bin/ollama","ps"],env=env,capture_output=True,text=True).stdout)
    else:
        out=[]; Q=json.load(open(S+"/questions.json"))
        for q in Q:
            t=time.time(); r=call("/api/chat",{"model":"same","stream":False,"think":False,"options":{"num_ctx":8192,"num_predict":1500},"messages":[{"role":"user","content":q["q"]}]}); x={**q,"t":r["message"]["content"],"secs":round(time.time()-t,1)}; x["ok"]=right(q,x["t"]); out.append(x); json.dump(out,open(S+"/plain-answers.json","w"),ensure_ascii=False)
        print("TOTAL",sum(x["ok"] for x in out),len(out),"mean s",round(sum(x["secs"] for x in out)/len(out),1))
finally: sv.terminate(); sv.wait(20)
