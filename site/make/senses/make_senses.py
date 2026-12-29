"""Real answers, speech and pictures for the memory, voice and picture tiles, made by the app on a spare port with throwaway data.
make_senses.py <port> <memory|voice|pictures>   Writes <part>.json here, and the sound and picture files into out/."""
import itertools,json,os,shutil,signal,subprocess,sys,time,urllib.request
from playwright.sync_api import sync_playwright
port=int(sys.argv[1]); PART=sys.argv[2]; S=os.path.dirname(os.path.abspath(__file__)); D=os.path.expanduser("~/.local/share/locally-ai"); AI=os.path.expanduser("~/AI"); O=S+"/out"; os.makedirs(O,exist_ok=True)
MODEL="Fast · Qwen3 4B abliterated"; FACTS=["The user is vegetarian.","The user cooks for two people.","The user has 15 minutes to cook in the evening."]
ASK="Suggest one dinner I can cook tonight, in one sentence."; TELL="Remember that I'm vegetarian and I cook for two people."
SAY={"en":"Your train leaves at ten past six. Pack the blue folder, and call Meera before you go.","hi":"आपकी ट्रेन छह बजकर दस मिनट पर है। नीली फ़ाइल साथ रख लीजिए।"}
DRAW={"boat":"A small paper boat floating on a rain puddle in a quiet street, early morning light, reflections, photograph","tea":"Watercolour painting of a hill town above terraced tea gardens, soft mist, loose brushwork","poster":"A bold flat poster of a round loaf of bread, with the words \"OPEN SUNDAY\" in large letters, two colours","fox":"A sleepy clay fox reading a tiny book under a lamp, stop-motion style, warm light"}
H=f"{S}/home-{port}"; shutil.rmtree(H,ignore_errors=True); os.makedirs(H); shutil.copy(D+"/models.ini",H); shutil.copy(D+"/app.json",H); os.makedirs(H+"/engines"); [os.symlink(f"{D}/engines/{x}",f"{H}/engines/{x}") for x in os.listdir(D+"/engines")]
env={**os.environ,"LAI_HOME":H,"LAI_PORT":str(port)}; out={}
eng=subprocess.Popen([D+"/engines/llama/llama-server","--models-preset",H+"/models.ini","--models-max","1","--host","127.0.0.1","--port",str(port),"--cors-origins","localhost","--path",AI+"/ui"],env=env,stdout=open(H+"/engine.log","w"),stderr=subprocess.STDOUT,start_new_session=True)
hlp=subprocess.Popen(["python3","-I","-B",AI+"/tools/server.py"],env=env,stdout=open(H+"/helper.log","w"),stderr=subprocess.STDOUT,start_new_session=True)
def save(): json.dump(out,open(f"{S}/{PART}.json","w"),ensure_ascii=False,indent=1)
def call(path,data,kind="application/json"):
    r=urllib.request.Request(f"http://127.0.0.1:{port+10}{path}",data if isinstance(data,bytes) or data is None else json.dumps(data).encode(),{"Content-Type":kind,"Origin":f"http://127.0.0.1:{port}"})
    try: return urllib.request.urlopen(r,timeout=120).read()
    except urllib.error.HTTPError as e: return json.dumps({"error":e.read().decode()[:300]}).encode()
try:
    for _ in range(80):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/health",timeout=1); urllib.request.urlopen(f"http://127.0.0.1:{port+10}/health",timeout=2); break
        except OSError: time.sleep(.25)
    if PART=="memory":
      out.update(model="Qwen3 4B, 2.5 GB",ask=ASK,tell=TELL,facts=FACTS,answers={})
      with sync_playwright() as p:
        g=p.chromium.launch(channel="chrome",args=["--disable-gpu","--disable-software-rasterizer"]).new_page(viewport={"width":1500,"height":950},bypass_csp=True); g.goto(f"http://127.0.0.1:{port}/"); g.wait_for_timeout(1500)
        ask=lambda q:g.evaluate("""async([m,q])=>{closeSettings();newChat();prefs.model=m;$("input").value=q;const t=performance.now();send();await new Promise(r=>setTimeout(r,300));while(controller&&performance.now()-t<90000)await new Promise(r=>setTimeout(r,100));const a=current.messages.at(-1);return{secs:+((performance.now()-t)/1000).toFixed(1),steps:(a.steps||[]).map(s=>[s.name,s.args,s.result]),reply:a.content,error:a.error||""}}""",[MODEL,q])
        mem=lambda op,**d:g.evaluate("([o,d])=>memoryCall(o,d)",[op,d])
        ask("hi"); mem("clear"); out["told"]=ask(TELL); print(out["told"],flush=True); out["saved"]=[m["text"] for m in g.evaluate("loadMemory()")]
        for on in itertools.product([0,1],repeat=3):
            mem("clear"); [mem("add",text=f,source="you") for f,x in zip(FACTS,on) if x]; r=ask(ASK); out["answers"]["".join(map(str,on))]=r; print(on,r["secs"],r["reply"],r["error"],flush=True)
    if PART=="voice":
        call("/extras/install",{"id":"speech"})
        while (x:=json.loads(call("/extras/status",{})).get("speech",{})).get("busy"): time.sleep(1)
        print("add-on",x,flush=True)
    for l,t in SAY.items() if PART=="voice" else ():
        s=time.time(); a=call("/speak",{"text":t,"lang":"en-us" if l=="en" else l,"voice":"af_heart" if l=="en" else "hf_alpha","speed":1.0}); made=time.time()-s
        if a[:4]!=b"RIFF": print("speech",l,a[:300],flush=True); continue
        open(f"{O}/{l}.wav","wb").write(a); s=time.time(); h=json.loads(call(f"/transcribe?lang={l}&quality=fast",a,"audio/wav")); out[l]={"text":t,"made":round(made,1),"heard":h.get("text",h),"typed":round(time.time()-s,1)}; print(out[l],flush=True)
    save()
    for k,t in DRAW.items() if PART=="pictures" else ():
        j=json.loads(call("/gen/start",{"kind":"image","prompt":t,"quality":"good","shape":"landscape","seed":7}))
        if "job" not in j: print("picture",j,flush=True); break
        while j["job"]["status"] in("queued","running"): time.sleep(2); j=json.loads(urllib.request.urlopen(f"http://127.0.0.1:{port+10}/gen/job?id={j['job']['id']}",timeout=20).read())
        x=j["job"]; print(k,x["status"],x["error"],round((x["finished"] or 0)-(x["started"] or 0)),flush=True)
        if x["status"]=="done": shutil.copy(f"{H}/outputs/"+x["output"].split("outputs/")[-1],f"{O}/{k}.png"); out[k]={"prompt":t,"secs":round(x["finished"]-x["started"]),"size":[x["width"],x["height"]]}; save()
finally:
    for q in (eng,hlp):
        try: os.killpg(q.pid,signal.SIGTERM)
        except OSError: pass
