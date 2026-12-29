"""60 questions with one right answer, made by a program with a fixed seed, so nobody picked them. Ten of each kind."""
import random,json,datetime as dt,os
R=random.Random(20261229); W=["banana","committee","Mississippi","strawberry","assessment","parallel","bookkeeper","occurrence","tennessee","embarrassment"]; Q=[]
def q(k,t,a): Q.append({"kind":k,"q":t,"a":a})
for i in range(10):
    n,p=R.randint(400,9800),R.randint(3,48); q("Percentages",f"What is {p}% of {n}?",round(n*p/100,2))
    k,b,tip=R.randint(3,9),R.randint(800,9000),R.choice([5,8,10,12,15]); q("Splitting a bill",f"A bill of {b} rupees plus a {tip}% tip is split equally between {k} people. How much does each person pay, to the nearest rupee?",round(b*(1+tip/100)/k))
    d=dt.date(R.randint(1950,2049),R.randint(1,12),R.randint(1,28)); q("Days of the week",f"What day of the week is {d.day} {d.strftime('%B')} {d.year}?",d.strftime("%A"))
    w=W[i]; c=R.choice(sorted(set(w.lower()))); q("Counting letters",f"How many times does the letter {c} appear in the word {w}?",w.lower().count(c))
    v=[R.randint(120,9900) for _ in range(6)]; q("Averages",f"What is the average of {', '.join(map(str,v))}? Give it to one decimal place.",round(sum(v)/6,1))
    a=dt.date(2026,R.randint(1,12),R.randint(1,28)); b2=a+dt.timedelta(days=R.randint(35,290)); f=lambda x:f"{x.day} {x.strftime('%B')} {x.year}"; q("Days between dates",f"How many days are there from {f(a)} to {f(b2)}?",(b2-a).days)
json.dump(Q,open(os.path.dirname(os.path.abspath(__file__))+"/questions.json","w"),indent=0); print(len(Q),Q[:6])
