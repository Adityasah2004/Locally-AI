"""Builds site/demo/ from the app's interface.  python3 site/make/build-demo.py [folder with the interface]"""
import re, shutil, sys, pathlib
here = pathlib.Path(__file__).resolve().parent; ui = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else here.parents[1] / "ui"); out = here.parent / "demo"
shutil.rmtree(out, ignore_errors=True); shutil.copytree(ui, out)
for f in (out / "vendor/katex").rglob("*"):
    if f.suffix in (".ttf", ".woff"): f.unlink()
for f in ("demo-start.js", "demo-end.js", "demo-data.js", "demo.css"): shutil.copy(here / f, out / f)
def edit(name, *pairs):
    p = out / name; t = p.read_text()
    for a, b in pairs:
        if not re.search(a, t): raise SystemExit(f"{name}: nothing matches {a}")
        t = re.sub(a, lambda m: m.expand(b) if "\\" in b else b, t)
    p.write_text(t)
edit("index.html", (r'(src|href)="/', r'\1="'), (r'<meta http-equiv="Content-Security-Policy" content="[^"]*">',
     '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'self\'; style-src \'self\' \'unsafe-inline\'; font-src \'self\' data:; img-src \'self\' data: blob:; media-src data: blob:; connect-src \'none\'; frame-src \'self\'; base-uri \'none\'; form-action \'none\'">\n<meta name="robots" content="noindex">'),
     (r'<title>[^<]*</title>', '<title>Locally AI, a demonstration</title>'), (r'<script src="boot.js"></script>', '<script src="demo-data.js"></script>\n<script src="demo-start.js"></script>\n<script src="boot.js"></script>'),
     (r'(<link rel="stylesheet" href="css/layout.css">)', r'\1\n<link rel="stylesheet" href="demo.css">'), (r'(<script src="shell.js"></script>)', r'\1\n<script src="demo-end.js"></script>'),
     (r'(<body[^>]*>)', r'\1\n<div id="demoStrip" role="note"><a href="../index.html">Back</a><span><span class="more">This is a demonstration. The people and events are made up, the replies are written in advance, and no AI is running.</span><span class="less">A demonstration. No AI is running.</span></span><button type="button" id="demoAgain">Start over</button></div>'))
edit("sealed.js", (r'"/frame\.html"', '"frame.html"'), (r'"/vendor/', '"vendor/'))
for f in (out / "css").glob("*.css"): f.write_text(re.sub(r"(url\([\"']?)/", r"\1../", f.read_text()))
print("demo:", round(sum(f.stat().st_size for f in out.rglob("*") if f.is_file()) / 1e6, 2), "MB")
