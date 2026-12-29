"""Which of the user's facts can a visitor read on each page? Also: contact details nobody gave.  facts.py <set...>"""
import json,re,sys,os,html
F={"demo":["Clay Tuesdays","Tuesday","6 pm","Fort Kochi","₹800","tools"],"books":["Paper Boat Books","Fort","₹100","₹60","₹900","11 am","8 pm","Sunday","022 5550 0119"],"dogs":["Muddy Paws","Baner","₹600","₹1,400","₹150","Saturday|to Sat","10 am","6 pm","020 5550 0184"],"plants":["Green Corner","Salt Lake","₹40","₹120","₹250","₹90","8 am","5 pm","every day|daily|Monday to Sunday|Monday - Sunday"],"tailor":["Stitch in Time","Karol Bagh","₹550","₹650","₹700","₹120","10 am","9 pm","Tuesday","011 5550 0163"],"maths":["Sum Total","8 to 12|8-12|8–12","online","Aundh","₹500","first lesson free|first lesson is free|free first lesson|first lesson","020 5550 0127"],"quiz":["Cafe Lantern","Panaji","14 March 2027|March 14, 2027","6 pm","four","₹200","₹5,000"],}
N=lambda s:re.sub(r"\s+","",re.sub(r"(\d):00",r"\1",s)).lower().replace("rs.","₹").replace("&","and")
tot={}
for k in sys.argv[1:]:
    for x in json.load(open(k+".json")):
        if not x.get("bytes",1): t=""
        else: t=open(f"{x['brief']}-{x['size']}-{k}.html").read()
        v=N(html.unescape(re.sub(r"<[^>]+>"," ",re.sub(r"<(script|style|svg|title).*?</\1>","",t,flags=re.S)))); miss=[f for f in F[x["brief"]] if not any(N(a) in v for a in f.split("|"))]; bad=re.findall(r"[\w.]+@[\w.]+\w|\[your[^\]]*\]|1234567890|555-\d{4}",html.unescape(re.sub(r"<(script|style).*?</\1>","",t,flags=re.S)),re.I)
        vis=html.unescape(re.sub(r"<[^>]+>"," ",re.sub(r"<(script|style|svg).*?</\1>","",t,flags=re.S))); given="".join(re.sub(r"\D","",f) for f in F[x["brief"]])
        bad+=[p for p in re.findall(r"\+?\d[\d ()-]{7,}\d",vis) if re.sub(r"\D","",p)[-8:] not in given]+re.findall(r"\d+,? [A-Z]\w+ (?:Road|Street)",vis)
        a=tot.setdefault((k,x["size"]),[0,0,0,0,0]); a[0]+=len(F[x["brief"]])-len(miss); a[1]+=len(F[x["brief"]]); a[2]+=not miss; a[3]+=bool(bad); a[4]+=x["secs"]; print(k,x["size"],x["brief"],"missing",miss,"made up",bad)
for k,a in tot.items(): print(k,"facts",a[0],"of",a[1],"complete pages",a[2],"pages with invented contacts",a[3],"seconds",round(a[4]))
