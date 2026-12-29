"""Opens public web pages only.

Checking an address and then opening it isn't enough: the page can redirect to this laptop, or its name can
point somewhere else a moment later (DNS rebinding). Here every connection, including each redirect, looks the
name up once, checks the answer, and connects to exactly the address that was checked.
"""
import http.client
import ipaddress
import socket
import urllib.parse
import urllib.request


class NotPublic(ValueError):
    pass


def is_public_ip(text) -> bool:
    try:
        ip = ipaddress.ip_address(str(text).split("%")[0])
    except ValueError:
        return False
    if ip.version == 6:
        inner = ip.ipv4_mapped or ip.sixtofour or (ip.teredo[1] if ip.teredo else None)
        if inner is None and ip in ipaddress.ip_network("64:ff9b::/96"):      # an IPv4 address written as IPv6
            inner = ipaddress.ip_address(int(ip) & 0xFFFFFFFF)
        if inner is not None:
            return is_public_ip(inner)
    return ip.is_global and not ip.is_multicast and not ip.is_reserved


def public_addresses(host, port):
    """The site's addresses, if every one of them is public."""
    ips = list(dict.fromkeys(i[4][0] for i in socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)))
    if not ips or not all(is_public_ip(ip) for ip in ips):
        raise NotPublic("pages on this laptop or your home network can't be opened")
    return ips


def _connect(address, timeout=socket._GLOBAL_DEFAULT_TIMEOUT, source_address=None, **_):
    host, port = address
    error = None
    for ip in public_addresses(host, port):
        try:
            return socket.create_connection((ip, port), timeout, source_address)
        except OSError as e:
            error = e
    raise error


class _HTTP(http.client.HTTPConnection):
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._create_connection = _connect


class _HTTPS(http.client.HTTPSConnection):        # the certificate is still checked against the site's name
    def __init__(self, *a, **k):
        super().__init__(*a, **k)
        self._create_connection = _connect


class _HTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_HTTP, req)


class _HTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_HTTPS, req)


class _Redirect(urllib.request.HTTPRedirectHandler):
    max_redirections = 6

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if urllib.parse.urlparse(newurl).scheme not in ("http", "https"):
            raise NotPublic("the page redirected to something that isn't a web page")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), _HTTPHandler, _HTTPSHandler, _Redirect)


def open_public(req, timeout=15):
    url = req.full_url if isinstance(req, urllib.request.Request) else req
    if urllib.parse.urlparse(url).scheme not in ("http", "https"):
        raise NotPublic("only http(s) pages can be opened")
    return _opener.open(req, timeout=timeout)


def from_helper(headers, port) -> bool:
    """For services only our own helper calls: browsers add Origin or Sec-Fetch-Site to what websites send, the helper doesn't."""
    return headers.get("Host", "").lower() in (f"127.0.0.1:{port}", f"localhost:{port}") and not headers.get("Origin") and not headers.get("Sec-Fetch-Site")
