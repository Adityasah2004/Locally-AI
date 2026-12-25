"""Mail accounts for Locally AI: Gmail plus any other IMAP/SMTP server.

Accounts live in ~/AI/connectors.json (readable only by you): "gmail" and the list "mail".
Message ids handed to the page and the model look like "<account>:<uid>". Server certificates are always checked.
"""
import datetime as dt
import email
import email.header
import email.policy
import email.utils
import imaplib
import ipaddress
import re
import smtplib
import socket
import ssl
import time
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from email.message import EmailMessage
from email.utils import getaddresses, make_msgid, parseaddr, parsedate_to_datetime
from html import unescape

_ext = {}        # load, save, lock, html_text (from server.py)
GMAIL = {"imap_host": "imap.gmail.com", "imap_port": 993, "imap_security": "ssl", "smtp_host": "smtp.gmail.com", "smtp_port": 465, "smtp_security": "ssl"}
PRESETS = {      # domain -> (imap, smtp, smtp port, smtp security, hint)
    "yahoo": ("imap.mail.yahoo.com", "smtp.mail.yahoo.com", 465, "ssl", "Yahoo needs an app password: Account security → App passwords."),
    "icloud": ("imap.mail.me.com", "smtp.mail.me.com", 587, "starttls", "iCloud needs an app-specific password from account.apple.com."),
    "zoho": ("imap.zoho.com", "smtp.zoho.com", 465, "ssl", "Turn on IMAP in Zoho Mail settings first. Accounts made in India use imap.zoho.in and smtp.zoho.in."),
    "zohoin": ("imap.zoho.in", "smtp.zoho.in", 465, "ssl", "Turn on IMAP in Zoho Mail settings first."),
    "fastmail": ("imap.fastmail.com", "smtp.fastmail.com", 465, "ssl", "Fastmail needs an app password: Settings → Privacy & Security."),
}
DOMAINS = {"yahoo.com": "yahoo", "yahoo.in": "yahoo", "yahoo.co.in": "yahoo", "ymail.com": "yahoo", "icloud.com": "icloud", "me.com": "icloud", "mac.com": "icloud",
           "zoho.com": "zoho", "zohomail.com": "zoho", "zohomail.in": "zohoin", "zoho.in": "zohoin", "fastmail.com": "fastmail", "fastmail.fm": "fastmail"}
MICROSOFT = {"outlook.com", "hotmail.com", "live.com", "msn.com", "outlook.in", "live.in"}
MS_NOTE = "Microsoft no longer lets apps sign in to Outlook.com mail with a password, so this address can't be connected here."


def setup(**ext):
    _ext.update(ext)


# ---------------- accounts ----------------
def accounts():
    c = _ext["load"]()
    out = []
    g = c.get("gmail") or {}
    if g.get("address") and g.get("app_password"):
        out.append({"id": "gmail", "name": "Gmail", "address": g["address"], "user": g["address"], "password": g["app_password"], **GMAIL})
    return out + list(c.get("mail") or [])


def public():
    return [{"id": a["id"], "name": a["name"], "address": a["address"], "server": a["imap_host"]} for a in accounts()]


def account(aid=None):
    al = accounts()
    if not al:
        raise ValueError("No mail account is connected yet. Open Settings → Connectors")
    if not aid:
        return al[0]
    want = str(aid).strip().lower()
    a = next((a for a in al if want in (a["id"], a["address"].lower(), a["name"].lower())), None)
    if not a:
        raise ValueError(f"No connected mail account called {str(aid)[:60]}")
    return a


def _ctx(host):
    ctx = ssl.create_default_context()
    if _is_this_laptop(host):          # e.g. Proton Mail Bridge, which makes its own certificate
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
    return ctx


def _is_this_laptop(host):
    try:
        return host == "localhost" or ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def _explain(e, what):
    if isinstance(e, ssl.SSLCertVerificationError):
        return f"The {what} server's security certificate isn't valid for this address, so nothing was sent"
    if isinstance(e, (socket.gaierror,)):
        return f"The {what} server's name wasn't found"
    if isinstance(e, (TimeoutError, socket.timeout)):
        return f"The {what} server didn't answer"
    if isinstance(e, ConnectionRefusedError):
        return f"The {what} server refused the connection on this port"
    return f"The {what} server couldn't be used ({type(e).__name__})"


def imap(a):
    try:
        if a["imap_security"] == "starttls":
            m = imaplib.IMAP4(a["imap_host"], int(a["imap_port"]), timeout=20)
            m.starttls(ssl_context=_ctx(a["imap_host"]))
        else:
            m = imaplib.IMAP4_SSL(a["imap_host"], int(a["imap_port"]), ssl_context=_ctx(a["imap_host"]), timeout=20)
    except (OSError, imaplib.IMAP4.error) as e:
        raise ValueError(_explain(e, "incoming mail"))
    try:
        m.login(a["user"], a["password"])
    except (imaplib.IMAP4.error, UnicodeEncodeError):
        _close(m)
        raise ValueError("Gmail refused the login. Use an app password (not your normal password); it needs 2-Step Verification on." if a["id"] == "gmail"
                         else f"{a['imap_host']} refused the login. Check the user name and password; many providers need an app password.")
    return m


def _close(m):
    try:
        m.logout()
    except Exception:
        pass


def _smtp(a):
    try:
        if a["smtp_security"] == "starttls":
            s = smtplib.SMTP(a["smtp_host"], int(a["smtp_port"]), timeout=30)
            s.starttls(context=_ctx(a["smtp_host"]))
        else:
            s = smtplib.SMTP_SSL(a["smtp_host"], int(a["smtp_port"]), timeout=30, context=_ctx(a["smtp_host"]))
    except (OSError, smtplib.SMTPException) as e:
        raise ValueError(_explain(e, "outgoing mail"))
    try:
        s.login(a["user"], a["password"])
    except (smtplib.SMTPException, UnicodeEncodeError):
        s.close()
        raise ValueError("The outgoing mail server refused the login")
    return s


def guess(d):
    """Server settings for an address: known providers, then Mozilla's public list (only the domain is sent), then the usual names."""
    addr = parseaddr(str(d.get("address", "")))[1].strip().lower()
    if "@" not in addr:
        raise ValueError("Enter your full email address")
    dom = addr.split("@")[1]
    if not re.fullmatch(r"[a-z0-9.-]+\.[a-z0-9-]+", dom):
        raise ValueError("Enter your full email address")
    if dom in MICROSOFT:
        raise ValueError(MS_NOTE)
    if dom in ("gmail.com", "googlemail.com"):
        return {"gmail": True}
    out = {"address": addr, "user": addr, "imap_host": "imap." + dom, "imap_port": 993, "imap_security": "ssl", "smtp_host": "smtp." + dom, "smtp_port": 465,
           "smtp_security": "ssl", "hint": "These are the usual names. Check them in your mail provider's help page.", "sure": False}
    if dom in DOMAINS:
        i, s, p, sec, hint = PRESETS[DOMAINS[dom]]
        return {**out, "imap_host": i, "smtp_host": s, "smtp_port": p, "smtp_security": sec, "hint": hint, "sure": True}
    try:
        with urllib.request.urlopen(f"https://autoconfig.thunderbird.net/v1.1/{dom}", timeout=8) as r:
            root = ET.fromstring(r.read(200_000))
        for tag, k in (("incomingServer", "imap"), ("outgoingServer", "smtp")):
            for s in root.iter(tag):
                sec = {"SSL": "ssl", "STARTTLS": "starttls"}.get(s.findtext("socketType"))
                if s.get("type") == k and sec:
                    user = (s.findtext("username") or "").replace("%EMAILADDRESS%", addr).replace("%EMAILLOCALPART%", addr.split("@")[0]).replace("%EMAILDOMAIN%", dom)
                    out.update({f"{k}_host": s.findtext("hostname"), f"{k}_port": int(s.findtext("port")), f"{k}_security": sec, "sure": True, "hint": ""})
                    out["user"] = user or addr
                    break
    except Exception:
        pass
    return out


def connect(d):
    addr = parseaddr(str(d.get("address", "")))[1].strip().lower()
    if "@" not in addr:
        raise ValueError("Enter your full email address")
    if not d.get("password"):
        raise ValueError("Enter the password")
    host = lambda k: re.sub(r"\s", "", str(d.get(k) or ""))[:200]
    a = {"id": "m" + uuid.uuid4().hex[:6], "name": re.sub(r"\s+", " ", str(d.get("name") or "")).strip()[:40] or addr.split("@")[1], "address": addr,
         "user": str(d.get("user") or addr).strip()[:200], "password": str(d["password"])}
    for k, dp in (("imap", 993), ("smtp", 465)):
        a[f"{k}_host"], a[f"{k}_port"] = host(f"{k}_host"), int(d.get(f"{k}_port") or dp)
        a[f"{k}_security"] = "starttls" if d.get(f"{k}_security") == "starttls" else "ssl"
        if not re.fullmatch(r"[A-Za-z0-9.:-]+", a[f"{k}_host"]) or not 0 < a[f"{k}_port"] < 65536:
            raise ValueError("Check the server names and ports")
    if a["imap_host"].endswith((".office365.com", ".outlook.com")):
        raise ValueError(MS_NOTE.replace("this address", "this server"))
    _close(imap(a))
    _smtp(a).close()
    with _ext["lock"]:
        c = _ext["load"]()
        c["mail"] = [x for x in c.get("mail") or [] if x["address"] != addr] + [a]
        _ext["save"](c)
    return {"connected": True, "address": addr}


def remove(d):
    with _ext["lock"]:
        c = _ext["load"]()
        c["mail"] = [x for x in c.get("mail") or [] if x["id"] != d.get("id")]
        _ext["save"](c)
    return {"connected": False}


def gmail_connect(d):
    addr = parseaddr(str(d.get("address", "")))[1].strip().lower()
    pw = re.sub(r"\s+", "", str(d.get("app_password", "")))
    if "@" not in addr or len(pw) < 12:
        raise ValueError("Enter your Gmail address and the 16-letter app password")
    _close(imap({"id": "gmail", "user": addr, "password": pw, **GMAIL}))
    with _ext["lock"]:
        c = _ext["load"]()
        c["gmail"] = {"address": addr, "app_password": pw}
        _ext["save"](c)
    return {"connected": True, "address": addr}


def gmail_remove(_=None):
    with _ext["lock"]:
        c = _ext["load"]()
        c.pop("gmail", None)
        _ext["save"](c)
    return {"connected": False}


# ---------------- reading ----------------
def _special(m, flag, a):
    typ, data = m.list()
    for line in data or []:
        s = line.decode("utf-8", "replace") if isinstance(line, bytes) else ""
        g = re.match(r'\((?P<f>[^)]*)\)\s+(?:"[^"]*"|NIL)\s+(?P<n>.+)$', s)
        if g and flag.lower() in g["f"].lower().split():
            n = g["n"].strip()
            return n if n.startswith('"') else f'"{n}"'
    if a["id"] == "gmail":
        return '"[Gmail]/All Mail"' if flag == "\\All" else '"[Gmail]/Drafts"'
    return "INBOX" if flag == "\\All" else '"Drafts"'


def _folder(m, a):
    return _special(m, "\\All", a) if a["id"] == "gmail" else "INBOX"


def hdr(v):
    try:
        return re.sub(r"\s+", " ", str(email.header.make_header(email.header.decode_header(v or ""))))
    except Exception:
        return str(v or "")


def body_text(msg):
    plain = html = None
    attachments = []
    for part in msg.walk() if msg.is_multipart() else [msg]:
        if part.is_multipart():
            continue
        if "attachment" in (part.get("Content-Disposition") or "").lower():
            attachments.append(part.get_filename() or "file")
            continue
        try:
            payload = part.get_content()
        except Exception:
            continue
        if part.get_content_type() == "text/plain" and plain is None:
            plain = payload
        elif part.get_content_type() == "text/html" and html is None:
            html = payload
    if (plain is None or not plain.strip()) and html:
        plain = unescape(_ext["html_text"](html))
    plain = re.sub(r"[\u034f\u200b-\u200f\u00ad\ufeff]", "", plain or "")
    return re.sub(r"\n\s*\n\s*\n+", "\n\n", plain.strip()), attachments


def _when(msg):
    try:
        return parsedate_to_datetime(str(msg["Date"])).timestamp()
    except Exception:
        return 0


def imap_query(q):
    """The common part of Gmail's search syntax, as IMAP search terms for other servers -> (terms, text literal or None)"""
    out, words = [], []
    day = lambda n: (dt.date.today() - dt.timedelta(days=n))
    fmt = lambda x: f"{x.day}-{['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][x.month - 1]}-{x.year}"
    quote = lambda v: '"' + v.replace("\\", "").replace('"', "") + '"'
    for neg, key, val in re.findall(r'(-?)(?:(\w+):)?("[^"]*"|\S+)', q):
        v, k, n = val.strip('"'), key.lower(), ["NOT"] if neg else []
        if not v:
            continue
        if k == "is" and v in ("unread", "read", "starred"):
            out += n + [{"unread": "UNSEEN", "read": "SEEN", "starred": "FLAGGED"}[v]]
        elif k in ("from", "to", "subject", "cc") and v.isascii():
            out += n + [k.upper(), quote(v)]
        elif k in ("newer_than", "older_than") and re.fullmatch(r"\d+[dmy]", v):
            days = int(v[:-1]) * {"d": 1, "m": 30, "y": 365}[v[-1]]
            out += n + ["SINCE" if k == "newer_than" else "BEFORE", fmt(day(min(days, 36500)))]
        elif k in ("after", "before") and re.fullmatch(r"\d{4}[/-]\d{1,2}[/-]\d{1,2}", v):
            try:
                out += n + ["SINCE" if k == "after" else "BEFORE", fmt(dt.date(*map(int, re.split("[/-]", v))))]
            except ValueError:
                pass
        elif k in ("in", "category", "label", "has", "is"):
            continue
        elif v.isascii():
            out += n + ["TEXT", quote(v)]
        else:
            words.append(v)
    return out or ["ALL"], " ".join(words) or None


def _search_uids(m, a, q, n):
    if a["id"] == "gmail":
        typ, data = m.uid("SEARCH", "X-GM-RAW", '"' + q.replace("\\", "").replace('"', "'") + '"') if q.isascii() else _literal(m, ["X-GM-RAW"], q)
    else:
        terms, text = imap_query(q)
        typ, data = _literal(m, terms + ["TEXT"], text) if text else m.uid("SEARCH", *terms)
    if typ != "OK":
        raise ValueError("The mail server didn't understand that search")
    return (data[0] or b"").split()[-n:][::-1]


def _literal(m, terms, text):
    m.literal = text.encode()
    return m.uid("SEARCH", "CHARSET", "UTF-8", *terms)


def fetch_messages(a, query, n, size=120_000):
    """[(uid, parsed message, seen)] newest first"""
    m = imap(a)
    try:
        typ, _d = m.select(_folder(m, a), readonly=True)
        if typ != "OK":
            raise ValueError("The inbox couldn't be opened")
        out = []
        for u in _search_uids(m, a, query, n):
            typ, msg = m.uid("FETCH", u, f"(FLAGS BODY.PEEK[]<0.{size}>)")
            raw = next((x[1] for x in msg if isinstance(x, tuple)), b"")
            flags = b" ".join(x[0] if isinstance(x, tuple) else x for x in msg if x)
            out.append((u.decode(), email.message_from_bytes(raw, policy=email.policy.default), b"\\Seen" in flags))
        return out
    finally:
        _close(m)


def search(d):
    query = re.sub(r"[\r\n]", " ", str(d.get("query") or "in:inbox")).strip()[:300]
    n = max(1, min(30, int(d.get("max") or 8)))
    al = [account(d["account"])] if d.get("account") else accounts() or [account()]
    out, errors = [], []
    for a in al:
        try:
            for uid, msg, seen in fetch_messages(a, query, n):
                body, att = body_text(msg)
                out.append({"id": f"{a['id']}:{uid}", "account": a["address"], "from": hdr(msg["From"]), "to": hdr(msg["To"]), "subject": hdr(msg["Subject"]), "date": str(msg["Date"] or ""),
                            "snippet": re.sub(r"\s+", " ", body)[:220], "attachments": att, "unread": not seen, "_t": _when(msg)})
        except (ValueError, OSError, imaplib.IMAP4.error) as e:
            if len(al) == 1:
                raise ValueError(str(e)) if isinstance(e, ValueError) else ValueError(_explain(e, "mail"))
            errors.append(f"{a['address']}: {e}")
    out.sort(key=lambda x: -x["_t"])
    out = out[:n]
    for x in out:
        x.pop("_t")
    return {"query": query, "count": len(out), "messages": out, **({"errors": errors} if errors else {})}


def split_id(v):
    aid, _, uid = str(v or "").rpartition(":")
    uid = re.sub(r"\D", "", uid)
    if not uid:
        raise ValueError("Which email? Give its id from email_search")
    return account(aid or "gmail"), uid


def read(d):
    a, uid = split_id(d.get("id"))
    m = imap(a)
    try:
        m.select(_folder(m, a), readonly=True)
        typ, msg = m.uid("FETCH", uid, "(BODY.PEEK[]<0.400000>)")
        raw = next((x[1] for x in msg if isinstance(x, tuple)), None)
    finally:
        _close(m)
    if not raw:
        raise ValueError("Email not found")
    em = email.message_from_bytes(raw, policy=email.policy.default)
    body, att = body_text(em)
    return {"id": f"{a['id']}:{uid}", "account": a["address"], "from": hdr(em["From"]), "to": hdr(em["To"]), "cc": hdr(em["Cc"]), "reply_to": hdr(em["Reply-To"]), "subject": hdr(em["Subject"]),
            "date": str(em["Date"] or ""), "message_id": str(em["Message-ID"] or ""), "body": body[:8000], "attachments": att}


# ---------------- writing ----------------
def _build(d, a):
    to = [x for _, x in getaddresses([str(d.get("to", ""))]) if "@" in x]
    if not to:
        raise ValueError("Who should it go to? Give an email address")
    line = lambda v, n: re.sub(r"[\r\n]+", " ", str(v or ""))[:n]
    msg = EmailMessage()
    msg["From"], msg["To"] = a["address"], ", ".join(to)
    if d.get("cc"):
        msg["Cc"] = ", ".join(x for _, x in getaddresses([str(d["cc"])]) if "@" in x)
    msg["Subject"] = line(d.get("subject"), 300)
    msg["Message-ID"] = make_msgid(domain=a["address"].split("@")[-1])
    msg["Date"] = email.utils.localtime()
    if d.get("in_reply_to"):
        msg["In-Reply-To"] = msg["References"] = line(d["in_reply_to"], 500)
    msg.set_content(str(d.get("body", ""))[:20000])
    return msg


def draft(d):
    a = account(d.get("account"))
    msg = _build(d, a)
    m = imap(a)
    try:
        box = _special(m, "\\Drafts", a)
        put = lambda: m.append(box, "(\\Draft)", imaplib.Time2Internaldate(time.time()), msg.as_bytes(policy=email.policy.SMTP))[0]
        if put() != "OK":
            m.create(box)              # new accounts may not have the folder yet
            if put() != "OK":
                raise ValueError("The mail server didn't accept the draft")
    finally:
        _close(m)
    return {"saved_draft": True, "to": msg["To"], "subject": msg["Subject"], "account": a["address"]}


def send(d):
    if d.get("confirmed") is not True:      # the page sets this only after the user clicks Send
        raise ValueError("Sending needs the user's approval")
    a = account(d.get("account"))
    msg = _build(d, a)
    with _smtp(a) as s:
        s.send_message(msg)
    return {"sent": True, "to": msg["To"], "subject": msg["Subject"], "account": a["address"]}


def recent_full(days=14, n=15):
    """For finding events: recent inbox mail of every account, with any calendar invitations inside."""
    out, errors = [], []
    for a in accounts():
        try:
            for uid, msg, _seen in fetch_messages(a, f"in:inbox newer_than:{days}d", n, 400_000):
                ics = []
                for p in msg.walk():
                    if p.get_content_type() in ("text/calendar", "application/ics"):
                        try:
                            c = p.get_content()
                            ics.append(c if isinstance(c, str) else c.decode("utf-8", "replace"))
                        except Exception:
                            pass
                out.append({"id": f"{a['id']}:{uid}", "key": f"{a['address']}|{msg['Message-ID'] or uid}", "from": hdr(msg["From"]), "subject": hdr(msg["Subject"]), "date": str(msg["Date"] or ""),
                            "body": body_text(msg)[0], "ics": ics})
        except (ValueError, OSError, imaplib.IMAP4.error) as e:
            errors.append(f"{a['address']}: {e}")
    return out, errors
