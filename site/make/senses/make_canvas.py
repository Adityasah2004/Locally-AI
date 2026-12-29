"""Real widgets, charts, diagrams and sheets for the canvas tiles, made by the app with throwaway data.  make_canvas.py <port> <model name in the app> <label>"""
import json,os,shutil,signal,subprocess,sys,time,urllib.request
from playwright.sync_api import sync_playwright
port,MODEL,LABEL=int(sys.argv[1]),sys.argv[2],sys.argv[3]; S=os.path.dirname(os.path.abspath(__file__)); D=os.path.expanduser("~/.local/share/locally-ai"); AI=os.path.expanduser("~/AI"); O=S+"/out"; os.makedirs(O,exist_ok=True)
ASK={"widget":"Make a small widget here with sliders for a loan's amount, interest rate and years. Show the monthly payment and the total interest in rupees.",
 "chart":"Chart this here as bars. Rain in Kochi in mm: June 650, July 690, August 430, September 270, October 290, November 160.",
 "diagram":"Draw a simple diagram here of the water cycle.",
 "sheet":"Make a budget sheet for a weekend trip in the canvas: train 1800, hotel 4200, food 2600, bus passes 400, museum 600. Add a total row with a formula.",
 "doc":"Write a one-page moving house checklist in the canvas, with a table of tasks and when to do them."}
H=f"{S}/home-{port}"; shutil.rmtree(H,ignore_errors=True); os.makedirs(H); shutil.copy(D+"/models.ini",H); shutil.copy(D+"/app.json",H); os.symlink(D+"/engines",H+"/engines"); env={**os.environ,"LAI_HOME":H,"LAI_PORT":str(port)}; out={"model":MODEL}
eng=subprocess.Popen([D+"/engines/llama/llama-server","--models-preset",H+"/models.ini","--models-max","1","--host","127.0.0.1","--port",str(port),"--cors-origins","localhost","--path",AI+"/ui"],env=env,stdout=open(H+"/engine.log","w"),stderr=subprocess.STDOUT,start_new_session=True)
hlp=subprocess.Popen(["python3","-I","-B",AI+"/tools/server.py"],env=env,stdout=open(H+"/helper.log","w"),stderr=subprocess.STDOUT,start_new_session=True)
try:
    for _ in range(80):
        try: urllib.request.urlopen(f"http://127.0.0.1:{port}/health",timeout=1); urllib.request.urlopen(f"http://127.0.0.1:{port+10}/health",timeout=2); break
        except OSError: time.sleep(.25)
    with sync_playwright() as p:
        g=p.chromium.launch(channel="chrome",args=["--disable-gpu","--disable-software-rasterizer"]).new_page(viewport={"width":1500,"height":950},bypass_csp=True); g.goto(f"http://127.0.0.1:{port}/"); g.wait_for_timeout(1500)
        for k,q in {"warm":"hi",**ASK}.items():
            r=g.evaluate("""async([m,q])=>{closeSettings();newChat();prefs.model=m;$("input").value=q;const t=performance.now();send();await new Promise(r=>setTimeout(r,300));while(controller&&performance.now()-t<150000)await new Promise(r=>setTimeout(r,100));const a=current.messages.at(-1),c=Object.values(current.canvases||{})[0];return{secs:+((performance.now()-t)/1000).toFixed(1),steps:(a.steps||[]).map(s=>s.name),reply:a.content,error:a.error||"",canvas:c?{type:c.type,title:c.title,content:c.versions.at(-1).content}:null}}""",[MODEL,q])
            if k=="warm": continue
            r["ask"]=q; out[k]=r; g.wait_for_timeout(1200); g.screenshot(path=f"{O}/{LABEL}-{k}.png"); v=g.locator(".viz:not(.viz-wait)").last
            if v.count(): v.screenshot(path=f"{O}/{LABEL}-{k}-only.png")
            print(LABEL,k,r["secs"],r["steps"],r["error"],"viz" if v.count() else "no viz",r["canvas"] and r["canvas"]["type"],flush=True); json.dump(out,open(f"{S}/canvas-{LABEL}.json","w"),ensure_ascii=False,indent=1)
finally:
    for q in (eng,hlp):
        try: os.killpg(q.pid,signal.SIGTERM)
        except OSError: pass
