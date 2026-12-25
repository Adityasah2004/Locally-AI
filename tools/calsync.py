"""Two-way calendars for Locally AI: Google Calendar (its API, with your own OAuth client) and any CalDAV server
(Nextcloud, iCloud, Fastmail, Zoho, Yahoo, Radicale…). Logins live in ~/AI/connectors.json.

Used by planner.py. Every function that reads events returns rows for its `events` table.
"""
import base64
import datetime as dt
import hashlib
import ipaddress
import json
import re
import secrets
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from zoneinfo import ZoneInfo

_ext = {}                         # load, save, lock, parse_ics
PAST, FUTURE = 45, 400            # days kept on the laptop
REDIRECT = "http://127.0.0.1:8090/oauth/google"
G_AUTH, G_TOKEN, G_API = "https://accounts.google.com/o/oauth2/v2/auth", "https://oauth2.googleapis.com/token", "https://www.googleapis.com/calendar/v3"
G_SCOPES = "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly"
_pending = {}                     # OAuth state -> what we need when the browser comes back
_tokens = {}
_tok_lock = threading.Lock()


def setup(**ext):
    _ext.update(ext)


def _update(fn):
    with _ext["lock"]:
        c = _ext["load"]()
        fn(c)
        _ext["save"](c)


def _window():
    now = dt.datetime.now(dt.timezone.utc)
    return now - dt.timedelta(days=PAST), now + dt.timedelta(days=FUTURE)


def _local_tz():
    try:
        name = open("/etc/timezone").read().strip()
    except OSError:
        import os
        name = os.path.realpath("/etc/localtime").split("zoneinfo/")[-1]
    try:
        ZoneInfo(name)
        return name
    except Exception:
        return "UTC"


# ================= Google =================
def google_begin(d):
    cid, sec = re.sub(r"\s", "", str(d.get("client_id", ""))), re.sub(r"\s", "", str(d.get("client_secret", "")))
    if not cid.endswith(".apps.googleusercontent.com") or not sec:
        raise ValueError("Paste both the client ID (it ends in .apps.googleusercontent.com) and the client secret")
    state, ver = secrets.token_urlsafe(24), secrets.token_urlsafe(64)
    for k in [k for k, v in _pending.items() if time.time() - v["at"] > 900]:
        _pending.pop(k, None)
    _pending[state] = {"cid": cid, "sec": sec, "ver": ver, "at": time.time()}
    chal = base64.urlsafe_b64encode(hashlib.sha256(ver.encode()).digest()).rstrip(b"=").decode()
    return {"url": G_AUTH + "?" + urllib.parse.urlencode({"client_id": cid, "redirect_uri": REDIRECT, "response_type": "code", "scope": G_SCOPES, "state": state,
                                                         "code_challenge": chal, "code_challenge_method": "S256", "access_type": "offline", "prompt": "consent"})}


def _token(params):
    req = urllib.request.Request(G_TOKEN, urllib.parse.urlencode(params).encode())
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.load(r)
    except urllib.error.HTTPError as e:
        try:
            j = json.load(e)
        except ValueError:
            j = {}
        if j.get("error") == "invalid_grant":
            raise ValueError("Google signed this app out. Connect Google Calendar again (apps left in “Testing” are signed out after 7 days)")
        raise ValueError("Google refused: " + str(j.get("error_description") or j.get("error") or e.code)[:200])


def google_finish(q):
    """The browser returns here after the user agreed. Returns the account id."""
    p = _pending.pop(q.get("state", ""), None)
    if not p or time.time() - p["at"] > 900:
        raise ValueError("This sign-in link is no longer valid. Start again from Settings → Connectors.")
    if q.get("error") or not q.get("code"):
        raise ValueError("Google Calendar wasn't connected" + (": access was declined" if q.get("error") == "access_denied" else ""))
    t = _token({"client_id": p["cid"], "client_secret": p["sec"], "code": q["code"], "code_verifier": p["ver"], "grant_type": "authorization_code", "redirect_uri": REDIRECT})
    if not t.get("refresh_token"):
        raise ValueError("Google didn't give lasting access. Remove the app at myaccount.google.com/connections and connect again")
    if "calendar.events" not in t.get("scope", ""):
        raise ValueError("Calendar access wasn't ticked on Google's page. Connect again and tick every box")
    _update(lambda c: c.__setitem__("google", {"client_id": p["cid"], "client_secret": p["sec"], "refresh_token": t["refresh_token"]}))
    _tokens["google"] = (t["access_token"], time.time() + int(t.get("expires_in", 3600)) - 120)
    return "google"


def _g(method, path, params=None, body=None, headers=None):
    with _tok_lock:
        tok = _tokens.get("google")
        if not tok or tok[1] < time.time():
            g = _ext["load"]().get("google")
            if not g:
                raise ValueError("Google Calendar isn't connected")
            t = _token({"client_id": g["client_id"], "client_secret": g["client_secret"], "refresh_token": g["refresh_token"], "grant_type": "refresh_token"})
            tok = _tokens["google"] = (t["access_token"], time.time() + int(t.get("expires_in", 3600)) - 120)
    req = urllib.request.Request(G_API + path + ("?" + urllib.parse.urlencode(params) if params else ""), json.dumps(body).encode() if body is not None else None,
                                 {"Authorization": "Bearer " + tok[0], "Content-Type": "application/json", **(headers or {})}, method=method)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        try:
            msg = json.load(e)["error"]["message"]
        except Exception:
            msg = f"HTTP {e.code}"
        if e.code == 401:
            _tokens.pop("google", None)
        if e.code in (404, 410):
            raise LookupError(msg)
        if e.code == 412:
            raise ValueError("This event was changed in Google meanwhile. Update the calendar and try again")
        raise ValueError("Google Calendar: " + msg[:200])


def google_calendars():
    out, page = [], None
    while True:
        r = _g("GET", "/users/me/calendarList", {"maxResults": 250, **({"pageToken": page} if page else {})})
        out += [{"remote": c["id"], "name": c.get("summaryOverride") or c.get("summary") or c["id"], "color": c.get("backgroundColor", ""), "write": c.get("accessRole") in ("owner", "writer"),
                 "hidden": not c.get("selected", False), "primary": bool(c.get("primary"))} for c in r.get("items", [])]
        page = r.get("nextPageToken")
        if not page:
            return out


def _g_when(x, tz):
    if x.get("date"):
        return x["date"] + "T00:00", 1, ""
    d = dt.datetime.fromisoformat(x["dateTime"])
    return d.astimezone().replace(tzinfo=None).strftime("%Y-%m-%dT%H:%M"), 0, ""


def google_events(cal):
    lo, hi = _window()
    out, page, path = [], None, f"/calendars/{urllib.parse.quote(cal['remote'], safe='')}/events"
    while True:
        r = _g("GET", path, {"singleEvents": "true", "maxResults": 2500, "timeMin": lo.strftime("%Y-%m-%dT%H:%M:%SZ"), "timeMax": hi.strftime("%Y-%m-%dT%H:%M:%SZ"), **({"pageToken": page} if page else {})})
        for e in r.get("items", []):
            if e.get("status") == "cancelled" or not e.get("start") or not e.get("end") or e.get("eventType") == "workingLocation":
                continue
            s, day, tz = _g_when(e["start"], "")
            en, _, _ = _g_when(e["end"], "")
            out.append({"uid": e.get("iCalUID", e["id"]), "title": (e.get("summary") or "(no title)")[:300], "start": s, "end": en, "all_day": day, "tz": tz, "location": (e.get("location") or "")[:300],
                        "notes": (e.get("description") or "")[:4000], "rrule": "", "exdates": "[]",
                        "remote": json.dumps({"id": e["id"], "series": e.get("recurringEventId", ""), "link": e.get("htmlLink", ""), "guests": len(e.get("attendees") or [])})})
        page = r.get("nextPageToken")
        if not page:
            return out


def _g_body(ev):
    tz = _local_tz()
    w = (lambda v: {"date": v[:10], "dateTime": None, "timeZone": None}) if ev["all_day"] else (lambda v: {"dateTime": v + ":00", "timeZone": tz, "date": None})
    b = {"summary": ev["title"], "location": ev["location"], "description": ev["notes"], "start": w(ev["start"]), "end": w(ev["end"])}
    if ev.get("rrule"):
        b["recurrence"] = ["RRULE:" + ev["rrule"]]
    if "remind" in ev:
        b["reminders"] = {"useDefault": False, "overrides": [] if ev["remind"] is None else [{"method": "popup", "minutes": min(40320, ev["remind"])}]}
    return b


def google_save(cal, ev, old=None):
    """Guests are never emailed from here (sendUpdates=none)."""
    path = f"/calendars/{urllib.parse.quote(cal['remote'], safe='')}/events"
    body = _g_body(ev)
    if not old:
        for k in ("start", "end"):
            body[k] = {a: b for a, b in body[k].items() if b is not None}
        return _g("POST", path, {"sendUpdates": "none"}, body)
    body.pop("recurrence", None)
    body.pop("reminders", None)
    return _g("PATCH", f"{path}/{urllib.parse.quote(json.loads(old['remote'])['id'], safe='')}", {"sendUpdates": "none"}, body)


def google_delete(cal, ev, only):
    r = json.loads(ev["remote"])
    eid = r["id"] if only or not r["series"] else r["series"]
    try:
        _g("DELETE", f"/calendars/{urllib.parse.quote(cal['remote'], safe='')}/events/{urllib.parse.quote(eid, safe='')}", {"sendUpdates": "none"})
    except LookupError:
        pass                      # already gone


# ================= CalDAV =================
NS = {"d": "DAV:", "c": "urn:ietf:params:xml:ns:caldav", "a": "http://apple.com/ns/ical/"}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a):
        return None


_opener = urllib.request.build_opener(_NoRedirect)


def _private(host):
    try:
        return all(ipaddress.ip_address(i[4][0].split("%")[0]).is_private for i in socket.getaddrinfo(host, None))
    except (OSError, ValueError):
        return False


def _check(url, base=None):
    """The password only goes over https (http is allowed inside your own network) and only to the site you entered."""
    p = urllib.parse.urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname or p.username:
        raise ValueError("Enter the calendar server's address, starting with https://")
    if p.scheme == "http" and not _private(p.hostname):
        raise ValueError("This server needs an https:// address, otherwise your password could be read on the way")
    if base:
        b = urllib.parse.urlparse(base)
        site = lambda h: h if re.fullmatch(r"[\d.:]+", h) or h.count(".") < 2 else ".".join(h.split(".")[-(3 if re.search(r"\.(co|com|org|net|ac|gov)\.[a-z]{2}$", h) else 2):])
        if site(p.hostname) != site(b.hostname) or (b.scheme == "https" and p.scheme != "https"):
            raise ValueError("The calendar server pointed to a different website, so the login wasn't sent there")
    return url


def _dav(acc, method, url, body=None, headers=None):
    auth = "Basic " + base64.b64encode(f"{acc['user']}:{acc['password']}".encode()).decode()
    for _ in range(5):
        _check(url, acc["url"])
        h = {"Authorization": auth, "User-Agent": "LocallyAI-calendar/1.0", **({"Content-Type": "application/xml; charset=utf-8"} if body else {}), **(headers or {})}
        req = urllib.request.Request(url, body.encode() if body else None, h, method=method)
        try:
            with _opener.open(req, timeout=30) as r:
                return r.read(30_000_000), r.headers, url
        except urllib.error.HTTPError as e:
            if e.code in (301, 302, 307, 308) and e.headers.get("Location"):
                url = urllib.parse.urljoin(url, e.headers["Location"])
                continue
            if e.code in (401, 403):
                raise ValueError("The calendar server refused the login. Many providers need an app password." if e.code == 401 else "The calendar server doesn't allow that")
            if e.code in (404, 410):
                raise LookupError("not found")
            if e.code == 412:
                raise ValueError("This event was changed elsewhere meanwhile. Update the calendar and try again")
            raise ValueError(f"The calendar server answered with an error ({e.code})")
        except (urllib.error.URLError, OSError) as e:
            why = getattr(e, "reason", e)
            raise ValueError("The calendar server's security certificate isn't valid" if "CERTIFICATE" in str(why).upper() else "The calendar server couldn't be reached")
    raise ValueError("The calendar server keeps redirecting")


def _multi(raw):
    try:
        root = ET.fromstring(raw)
    except ET.ParseError:
        raise ValueError("That address isn't a CalDAV server")
    for r in root.findall("d:response", NS):
        props = {}
        for ps in r.findall("d:propstat", NS):
            if " 200" in (ps.findtext("d:status", "", NS) or " 200"):
                for p in ps.findall("d:prop/*", NS):
                    props[p.tag] = p
        yield r.findtext("d:href", "", NS), props


def _propfind(acc, url, props, depth=0):
    x = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav" xmlns:a="http://apple.com/ns/ical/"><d:prop>' + props + "</d:prop></d:propfind>"
    raw, _, final = _dav(acc, "PROPFIND", url, x, {"Depth": str(depth)})
    return [(urllib.parse.urljoin(final, h), p) for h, p in _multi(raw)]


def _href(acc, url, prop, ns):
    for _, p in _propfind(acc, url, f"<{'c' if ns == 'c' else 'd'}:{prop}/>"):
        e = p.get(f"{{{NS[ns]}}}{prop}")
        h = e.findtext("d:href", None, NS) if e is not None else None
        if h:
            return urllib.parse.urljoin(url, h)


def caldav_calendars(acc):
    home, tried = None, []
    root = urllib.parse.urljoin(acc["url"], "/")
    for start in dict.fromkeys([acc["url"], root + ".well-known/caldav", root]):
        try:
            who = _href(acc, start, "current-user-principal", "d")
            home = _href(acc, who or start, "calendar-home-set", "c")
            if home:
                break
        except (LookupError, ValueError) as e:
            tried.append(e)
            if "login" in str(e) or "different website" in str(e):
                raise
    out = []
    for url, p in _propfind(acc, home or acc["url"], "<d:resourcetype/><d:displayname/><a:calendar-color/><c:supported-calendar-component-set/><d:current-user-privilege-set/>", 1):
        rt, comp, priv = (p.get(f"{{{NS[n]}}}{t}") for n, t in (("d", "resourcetype"), ("c", "supported-calendar-component-set"), ("d", "current-user-privilege-set")))
        if rt is None or rt.find("c:calendar", NS) is None or (comp is not None and len(comp) and not any(x.get("name") == "VEVENT" for x in comp)):
            continue
        rights = {x.tag.split("}")[1] for x in priv.iter()} if priv is not None else {"all"}
        name, color = p.get("{DAV:}displayname"), p.get(f"{{{NS['a']}}}calendar-color")
        out.append({"remote": url, "name": (name.text if name is not None and name.text else urllib.parse.unquote(url.rstrip("/").split("/")[-1]))[:80],
                    "color": (color.text or "")[:7] if color is not None else "", "write": bool(rights & {"all", "write", "write-content", "bind"}), "hidden": False, "primary": not out})
    if not out:
        raise ValueError(str(tried[0]) if tried and isinstance(tried[0], ValueError) else "No calendars were found at that address")
    return out


def caldav_connect(d):
    acc = {"id": "c" + uuid.uuid4().hex[:6], "name": re.sub(r"\s+", " ", str(d.get("name") or "")).strip()[:40], "url": str(d.get("url", "")).strip()[:1000], "user": str(d.get("user", "")).strip()[:200],
           "password": str(d.get("password", ""))}
    if acc["url"] and "://" not in acc["url"]:
        acc["url"] = "https://" + acc["url"]
    _check(acc["url"])
    if not acc["user"] or not acc["password"]:
        raise ValueError("Enter the user name and password")
    acc["name"] = acc["name"] or urllib.parse.urlparse(acc["url"]).hostname
    cals = caldav_calendars(acc)
    _update(lambda c: c.__setitem__("caldav", [x for x in c.get("caldav") or [] if (x["url"], x["user"]) != (acc["url"], acc["user"])] + [acc]))
    return acc["id"], cals


def _acc(aid):
    a = next((a for a in _ext["load"]().get("caldav") or [] if a["id"] == aid), None)
    if not a:
        raise ValueError("That calendar account isn't connected any more")
    return a


def caldav_events(cal):
    lo, hi = _window()
    q = ('<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"><d:prop><d:getetag/><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR">'
         f'<c:comp-filter name="VEVENT"><c:time-range start="{lo:%Y%m%dT%H%M%SZ}" end="{hi:%Y%m%dT%H%M%SZ}"/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>')
    raw, _, final = _dav(_acc(cal["account"]), "REPORT", cal["remote"], q, {"Depth": "1"})
    out = []
    for h, p in _multi(raw):
        data, tag = p.get(f"{{{NS['c']}}}calendar-data"), p.get("{DAV:}getetag")
        if data is None or not data.text:
            continue
        try:
            rows, _sk = _ext["parse_ics"](data.text)
        except ValueError:
            continue
        for r in rows:
            r["remote"] = json.dumps({"id": urllib.parse.urljoin(final, h), "etag": tag.text if tag is not None else "", "parts": len(rows)})
            out.append(r)
    return out


def _put(acc, url, ics, headers):
    _dav(acc, "PUT", url, ics, {"Content-Type": "text/calendar; charset=utf-8", **headers})


def _edit_ics(text, new):
    """Change only the given properties of the single event in `text`; everything else in it stays. new: NAME -> full line or None"""
    lines, out, depth, inside, done = re.sub(r"\r?\n[ \t]", "", text).replace("\r", "").split("\n"), [], 0, False, False
    for ln in lines:
        up = ln.upper()
        if up == "BEGIN:VEVENT":
            inside = True
        elif up == "END:VEVENT":
            out += [v for v in new.values() if v]
            inside, done = False, True
        elif inside and up.startswith("BEGIN:"):
            depth += 1
        elif inside and up.startswith("END:"):
            depth -= 1
        elif inside and depth == 0 and re.split("[;:]", up, maxsplit=1)[0] in new:
            continue
        if ln:
            out.append(ln)
    if not done:
        raise ValueError("The event on the server couldn't be read")
    return "\r\n".join(_ext["fold"](out)) + "\r\n"


def caldav_save(cal, ev, old=None):
    acc = _acc(cal["account"])
    lines = _ext["ics_lines"](ev)              # {NAME: line} for the event
    stamp = dt.datetime.now(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    if not old:
        uid = f"{uuid.uuid4()}@locally-ai"
        body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Locally AI//Planner//EN", "BEGIN:VEVENT", "UID:" + uid, "DTSTAMP:" + stamp] + [v for v in lines.values() if v]
        if ev.get("remind") is not None:
            body += ["BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Reminder", f"TRIGGER:-PT{ev['remind']}M", "END:VALARM"]
        _put(acc, urllib.parse.urljoin(cal["remote"].rstrip("/") + "/", uid.split("@")[0] + ".ics"), "\r\n".join(_ext["fold"](body + ["END:VEVENT", "END:VCALENDAR"])) + "\r\n", {"If-None-Match": "*"})
        return
    r = json.loads(old["remote"])
    if r["parts"] > 1:
        raise ValueError("Some dates of this repeating event were changed separately. Edit it in its own calendar app")
    raw, h, _ = _dav(acc, "GET", r["id"])
    tag = h.get("ETag") or r["etag"]
    _put(acc, r["id"], _edit_ics(raw.decode("utf-8", "replace"), {**lines, "DURATION": None, "DTSTAMP": "DTSTAMP:" + stamp, "LAST-MODIFIED": None}), {"If-Match": tag} if tag else {})


def caldav_delete(cal, ev, only_line):
    """only_line: an EXDATE line to skip one date of a repeating event, or None to delete it all"""
    acc, r = _acc(cal["account"]), json.loads(ev["remote"])
    if only_line:
        if r["parts"] > 1:
            raise ValueError("Some dates of this repeating event were changed separately. Edit it in its own calendar app")
        raw, h, _ = _dav(acc, "GET", r["id"])
        text = raw.decode("utf-8", "replace")
        tag = h.get("ETag") or r["etag"]
        _put(acc, r["id"], _edit_ics(text, {"\0": only_line}), {"If-Match": tag} if tag else {})
        return
    try:
        _dav(acc, "DELETE", r["id"])
    except LookupError:
        pass


def disconnect(aid):
    if aid == "google":
        g = _ext["load"]().get("google") or {}
        _tokens.pop("google", None)
        _update(lambda c: c.pop("google", None))
        if g.get("refresh_token"):
            try:
                urllib.request.urlopen(urllib.request.Request("https://oauth2.googleapis.com/revoke", urllib.parse.urlencode({"token": g["refresh_token"]}).encode()), timeout=10).close()
            except Exception:
                pass
    else:
        _update(lambda c: c.__setitem__("caldav", [x for x in c.get("caldav") or [] if x["id"] != aid]))
