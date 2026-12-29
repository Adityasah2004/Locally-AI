"""Locally AI's engine with the settings the app writes: same file, same prompts, same length as plain.py speed."""
import json,os,subprocess,time,urllib.request
S=os.path.dirname(os.path.abspath(__file__)); D=os.path.expanduser("~/.local/share/locally-ai"); P=44090
e=subprocess.Popen([D+"/engines/llama/llama-server","--models-preset",D+"/models.ini","--models-max","1","--host","127.0.0.1","--port",str(P)],stdout=open(S+"/eng.log","w"),stderr=subprocess.STDOUT)
try:
    for _ in range(80):
        try: urllib.request.urlopen(f"http://127.0.0.1:{P}/health",timeout=1); break
        except OSError: time.sleep(.25)
    for i in range(4):
        r=json.load(urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{P}/v1/chat/completions",json.dumps({"model":"Fast · Qwen3 4B abliterated","max_tokens":300,"temperature":0,"messages":[{"role":"user","content":f"Write a long story about a lighthouse keeper. Version {i}."}]}).encode(),{"Content-Type":"application/json"}),timeout=200)); print("speed",i,round(r["timings"]["predicted_per_second"],1),"tok/s",r["timings"]["predicted_n"],flush=True)
finally: e.terminate(); e.wait(20)
