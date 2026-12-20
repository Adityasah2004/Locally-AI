#!/usr/bin/env python3
"""Quick test: ask.py "<model name>" "<prompt>" [image_path]"""
import base64, json, sys, urllib.request

model, prompt = sys.argv[1], sys.argv[2]
content = prompt
if len(sys.argv) > 3:
    b64 = base64.b64encode(open(sys.argv[3], "rb").read()).decode()
    content = [{"type": "text", "text": prompt},
               {"type": "image_url", "image_url": {"url": f"data:image/png;base64,{b64}"}}]
body = json.dumps({"model": model, "messages": [{"role": "user", "content": content}],
                   "max_tokens": 200}).encode()
req = urllib.request.Request("http://127.0.0.1:8080/v1/chat/completions", body,
                             {"Content-Type": "application/json"})
d = json.load(urllib.request.urlopen(req, timeout=600))
print(d["choices"][0]["message"]["content"].strip())
t = d.get("timings", {})
print(f"--> {t.get('predicted_per_second', 0):.1f} tokens/s writing, {t.get('prompt_per_second', 0):.0f} tokens/s reading")
