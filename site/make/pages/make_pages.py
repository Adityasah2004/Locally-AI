"""The same requests, one try each: in Locally AI, and to the same model file with nothing around it.  make_pages.py <app|plain> <port>"""
import json,os,re,shutil,signal,subprocess,sys,time,urllib.request
K,port=sys.argv[1],int(sys.argv[2]); S=os.path.dirname(os.path.abspath(__file__)); D=os.path.expanduser("~/.local/share/locally-ai"); AI=os.path.expanduser("~/AI")
MODELS={"1.7b":"Fast · Qwen3 1.7B abliterated","4b":"Fast · Qwen3 4B abliterated"}
BRIEFS=json.load(open(S+"/requests.json")); UI=AI+"/ui"; K2=K
H=f"{S}/home-{port}"; shutil.rmtree(H,ignore_errors=True); os.makedirs(H); shutil.copy(D+"/models.ini",H); env={**os.environ,"LAI_HOME":H,"LAI_PORT":str(port)}
eng=subprocess.Popen([D+"/engines/llama/llama-server","--models-preset",H+"/models.ini","--models-max","1","--host","127.0.0.1","--port",str(port),"--cors-origins","localhost","--path",UI],env=env,stdout=open(H+"/engine.log","w"),stderr=subprocess.STDOUT,start_new_session=True)
hlp=subprocess.Popen(["python3","-I","-B",AI+"/tools/server.py"],env=env,stdout=open(H+"/helper.log","w"),stderr=subprocess.STDOUT,start_new_session=True); out=[]
def post(m,q,n=6000):
    r=urllib.request.Request(f"http://127.0.0.1:{port}/v1/chat/completions",json.dumps({"model":m,"messages":[{"role":"user","content":q}],"max_tokens":n,"chat_template_kwargs":{"enable_thinking":False}}).encode(),{"Content-Type":"application/json"}); return json.load(urllib.request.urlopen(r,timeout=400))
def keep(x,html):
    x["bytes"]=len(html); out.append(x); open(f"{S}/{x['brief']}-{x['size']}-{K2}.html","w").write(html); json.dump(out,open(f"{S}/{K2}.json","w"),ensure_ascii=False,indent=1); print({k:v for k,v in x.items() if k not in("args","reply")},flush=True)
try:
    for _ in range(80):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/health",timeout=1); urllib.request.urlopen(f"http://127.0.0.1:{port+10}/health",timeout=2); break
        except OSError: time.sleep(.25)
    if K=="plain":
        for s,m in MODELS.items():
            post(m,"hi",5)
            for b,q in BRIEFS.items():
                t=time.time(); r=post(m,q+" Give me one complete HTML file with its CSS inside."); c=r["choices"][0]; txt=c["message"]["content"]; f=re.search(r"```(?:html)?\s*\n(.*?)(?:```|\Z)",txt,re.S)
                keep({"brief":b,"size":s,"secs":round(time.time()-t,1),"end":c["finish_reason"],"tokens":r["usage"]["completion_tokens"],"reply":txt},f[1] if f else txt)
    else:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            g=p.chromium.launch(channel="chrome",args=["--disable-gpu","--disable-software-rasterizer"]).new_page(viewport={"width":1500,"height":950},bypass_csp=True); g.goto(f"http://127.0.0.1:{port}/"); g.wait_for_timeout(1500)
            for s,m in MODELS.items():
                post(m,"hi",5)
                for b,q in BRIEFS.items():
                    r=g.evaluate("""async([m,q])=>{closeSettings();newChat();prefs.model=m;$("input").value=q;const t=performance.now();send();await new Promise(r=>setTimeout(r,300));while(controller&&performance.now()-t<120000)await new Promise(r=>setTimeout(r,100));
                      const a=current.messages.at(-1),c=Object.values(current.canvases||{})[0];return{secs:+((performance.now()-t)/1000).toFixed(1),model:a.model,args:(a.steps||[]).map(s=>[s.name,s.args]),reply:a.content,error:a.error||"",html:c?c.versions.at(-1).content:""}}""",[m,q]); h=r.pop("html"); keep({"brief":b,"size":s,**r},h)
finally:
    for q in (eng,hlp):
        try: os.killpg(q.pid,signal.SIGTERM)
        except OSError: pass
    time.sleep(1)
