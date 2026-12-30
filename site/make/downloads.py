"""Writes the number of downloads into the page and into downloads.svg.

The publish workflow runs this, so visitors' browsers never have to ask GitHub.
It adds up the AppImage and .deb files of every release. Checksum files don't count.
Below SHOW_FROM the page shows nothing and the badge shows the latest version.
If GitHub can't be reached, both stay as they are in the repository.
"""
import json, os, re, sys, urllib.request
from datetime import datetime, timezone
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
REPO = "Adityasah2004/Locally-AI"
SHOW_FROM = 0   # for example, 100 hides the number until there are 100 downloads


def releases():
    page, found = 1, []
    while True:
        ask = urllib.request.Request(f"https://api.github.com/repos/{REPO}/releases?per_page=100&page={page}",
                                     headers={"Accept": "application/vnd.github+json", "User-Agent": "website-build"})
        if os.environ.get("GITHUB_TOKEN"):
            ask.add_header("Authorization", "Bearer " + os.environ["GITHUB_TOKEN"])
        with urllib.request.urlopen(ask, timeout=20) as r:
            part = json.load(r)
        found += part
        if len(part) < 100:
            return found
        page += 1


def total(rel):
    return sum(a["download_count"] for r in rel for a in r["assets"] if a["name"].endswith((".AppImage", ".deb")))


def sentence(n, day):
    times = "once" if n == 1 else f"{n:,} times"
    return f"Downloaded {times}, counted by GitHub on {day.day} {day:%B %Y}."


def badge(value, label="downloads"):
    left, right = 84, 18 + 8 * len(value)
    w = left + right
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="24" viewBox="0 0 {w} 24" role="img" aria-label="{label}: {value}">'
            f'<clipPath id="c"><rect width="{w}" height="24" rx="6"/></clipPath><g clip-path="url(#c)">'
            f'<rect width="{left}" height="24" fill="#1c2033"/><rect x="{left}" width="{right}" height="24" fill="#3b4ccb"/></g>'
            f'<g fill="#fff" font-family="Verdana,DejaVu Sans,sans-serif" font-size="12" text-anchor="middle">'
            f'<text x="{left / 2:g}" y="16">{label}</text><text x="{left + right / 2:g}" y="16" font-weight="bold">{value}</text></g></svg>\n')


def main():
    try:
        rel = releases()
        n = total(rel)
    except Exception as e:
        print("No number this time:", e, file=sys.stderr)
        return
    show = n >= SHOW_FROM
    line = sentence(n, datetime.now(timezone.utc)) if show else ""
    page = SITE / "index.html"
    text, done = re.subn(r"<!--downloads-->.*?<!--/downloads-->",
                         f"<!--downloads-->{line}<!--/downloads-->", page.read_text("utf-8"), flags=re.S)
    if done != 1:
        sys.exit("index.html needs exactly one downloads marker")
    page.write_text(text, "utf-8")
    (SITE / "downloads.svg").write_text(badge(f"{n:,}") if show else badge(rel[0]["tag_name"], "version"), "utf-8")
    print(n, "downloads,", "shown" if show else f"hidden until {SHOW_FROM}")


if __name__ == "__main__":
    main()
