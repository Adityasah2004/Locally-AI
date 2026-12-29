import re
MO="Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec"
NUM={"zero":0,"one":1,"two":2,"three":3,"four":4,"five":5,"six":6,"seven":7,"eight":8,"nine":9,"ten":10}
def right(q,t):
    """Right when the answer given (in bold, or the last one said) matches. Same rule for both programs."""
    t=re.sub(r"<think>.*?</think>","",t,flags=re.S).replace("\\,","").replace("{,}",",")
    if q["kind"]=="Days of the week":
        d=re.findall(r"(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day",t); return bool(d) and d[-1]==q["a"]
    if q["kind"]=="Days between dates": t=re.sub(r"\*\*(?=\d{1,2}(?:st|nd|rd|th)? (?:%s))|\b\d{1,2}(?:st|nd|rd|th)?,? (?:%s)[a-z]*(?:,? \d{4})?|\b(?:%s)[a-z]* \d{1,2}(?:st|nd|rd|th)?(?:,? \d{4})?"%((MO,)*3)," ",t)
    word=lambda s:re.sub(r"\b("+"|".join(NUM)+r")\b",lambda m:str(NUM[m[1].lower()]),s,flags=re.I)
    s=word(re.sub(r"(?<=\d),(?=\d)","",t)); nums=lambda x:[float(n) for n in re.findall(r"(?<![\w.])\d+(?:\.\d+)?",x)]
    bold=[n for b in re.findall(r"\*\*([^*]+)\*\*|\\boxed\{([^}]*)\}",s) for x in b for n in nums(x)]; tol=0.06 if q["kind"] in("Averages","Percentages") else 0.5 if q["kind"]=="Splitting a bill" else 0
    if q["kind"]=="Days between dates": ok=lambda n:n in (q["a"],q["a"]+1)          # with or without counting both end days
    else: ok=lambda n:abs(n-q["a"])<=tol+1e-9
    if q["kind"]=="Counting letters":
        m=re.findall(r"(?:appears?|occurs?|is|are|contains?|there are|has)\D{0,40}?(\d+)(?=\D{0,12}(?:times?|\b"+r"|occurrence))",s); c=bold or [float(x) for x in m] or nums(s); return bool(c) and ok(c[-1])
    c=bold or nums(s); return bool(c) and (ok(c[-1]) or (len(c)>0 and any(ok(n) for n in c[-2:])))
