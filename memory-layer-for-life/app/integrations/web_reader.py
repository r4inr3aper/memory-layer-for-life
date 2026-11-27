"""Reads the text of a web page for the assistant: free, with no third-party service.

The user pastes a link (a blog post, an article, a job page, a short ``lnkd.in`` link) and
the assistant needs what it says. This fetches the page from the server and extracts its
readable text and the preview data pages publish for link cards (Open Graph, Twitter
cards, and JSON-LD), with the standard library only.

What it does not do, on purpose:

* It identifies itself. The request says what it is; it never pretends to be a search
  engine's crawler or a browser to get past a site's bot checks.
* It does not sign in. LinkedIn, Instagram, Facebook, and similar apps show most posts
  only to signed-in people; a page that answers with a login screen is reported as
  needing sign-in, so the assistant can ask the user to paste the text instead of
  guessing what the post said.
* It does not run JavaScript. A page built entirely in the browser yields only its preview
  text, and says so.

Because the address comes from a model (and from whatever the model read), fetching it is
a server-side request forgery risk: ``http://169.254.169.254/`` or ``http://localhost/``
would reach this machine's private network. Every connection is therefore checked where
it is made (``PublicOnlyBackend``): the host is resolved once, every address must be a
public one, and the connection goes to that checked address, so a name that resolves to a
private address, a redirect to one, and a DNS answer that changes between lookup and
connect are all refused. Size and time are bounded.
"""

import asyncio
import ipaddress
import json
import re
import socket
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from html.parser import HTMLParser
from typing import Any, Final
from urllib.parse import urljoin, urlsplit, urlunsplit

import httpcore
import httpx

from app.domain.brand import PRODUCT_NAME
from app.integrations.document_text import read_document_text

USER_AGENT: Final = (
    f"Mozilla/5.0 (compatible; {PRODUCT_NAME}Assistant/1.0; reads links the user shares)"
)

MAX_URL_CHARS: Final = 2000
MAX_REDIRECTS: Final = 5
ALLOWED_PORTS: Final = frozenset({80, 443})
# Below this, a page's body text is treated as "nothing there" and its preview is used.
MIN_BODY_CHARS: Final = 200

_HTML_TYPES: Final = frozenset({"text/html", "application/xhtml+xml"})
_PDF_TYPE: Final = "application/pdf"
_JSON_TYPES: Final = frozenset({"application/json", "application/ld+json"})
# Path pieces of the page a site shows instead of content when it wants a sign-in.
_LOGIN_PATHS: Final = (
    "/login",
    "/signin",
    "/sign-in",
    "/authwall",
    "/checkpoint",
    "/uas/login",
    "/accounts/login",
    "/i/flow/login",
    "/auth/",
)
# Statuses that mean "not for you": sign-in or bot wall (LinkedIn answers 999).
_WALL_STATUSES: Final = frozenset({401, 403, 429, 999})


class UnreadableLinkError(Exception):
    """The link cannot be read. ``message`` is written for the assistant to relay."""

    def __init__(self, message: str, *, needs_sign_in: bool = False) -> None:
        super().__init__(message)
        self.message = message
        self.needs_sign_in = needs_sign_in


@dataclass(frozen=True, slots=True)
class WebPage:
    url: str
    title: str | None
    site: str | None
    author: str | None
    published: str | None
    text: str
    # True when only the page's preview text was available (a card, not the whole page).
    preview_only: bool
    truncated: bool


# --- Public-only networking ------------------------------------------------------------


def is_public_address(address: str) -> bool:
    """Whether an IP address is on the public internet (not private, loopback, link-local,
    shared, multicast, or reserved), looking through IPv4-mapped IPv6 forms."""
    try:
        ip = ipaddress.ip_address(address.split("%", 1)[0])
    except ValueError:
        return False
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return ip.is_global


async def resolve_public(host: str, port: int) -> list[str]:
    """The addresses of ``host`` if every one is public; an empty list otherwise."""
    loop = asyncio.get_running_loop()
    infos = await loop.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    addresses = [str(info[4][0]) for info in infos]
    if not addresses or not all(is_public_address(address) for address in addresses):
        return []
    return addresses


class PublicOnlyBackend(httpcore.AnyIOBackend):
    """Connects only to public addresses, checking the address it actually connects to."""

    async def connect_tcp(
        self,
        host: str,
        port: int,
        timeout: float | None = None,
        local_address: str | None = None,
        socket_options: Iterable[Any] | None = None,
    ) -> httpcore.AsyncNetworkStream:
        try:
            addresses = await resolve_public(host, port)
        except OSError as error:
            raise httpcore.ConnectError(f"The name {host!r} did not resolve.") from error
        if not addresses:
            raise httpcore.ConnectError("That address is not a public website.")
        last_error: Exception | None = None
        for address in addresses:
            try:
                return await super().connect_tcp(
                    address, port, timeout, local_address, socket_options
                )
            except httpcore.ConnectError as error:
                last_error = error
        raise httpcore.ConnectError("Could not connect.") from last_error


class PublicOnlyTransport(httpx.AsyncHTTPTransport):
    """httpx's transport with its connection pool swapped for one that uses
    ``PublicOnlyBackend``. A test proves the guard is in force, because this reaches into
    httpx's pool."""

    def __init__(self) -> None:
        super().__init__(limits=httpx.Limits(max_connections=10, max_keepalive_connections=0))
        self._pool = httpcore.AsyncConnectionPool(
            ssl_context=httpx.create_ssl_context(),
            max_connections=10,
            max_keepalive_connections=0,
            network_backend=PublicOnlyBackend(),
        )


# --- The reader ------------------------------------------------------------------------


class WebReader:
    def __init__(
        self,
        *,
        timeout_seconds: float = 15.0,
        max_bytes: int = 2_000_000,
        max_chars: int = 10_000,
        client: httpx.AsyncClient | None = None,
    ) -> None:
        """``client`` replaces the guarded client in tests only."""
        self._max_bytes = max_bytes
        self._max_chars = max_chars
        self._client = client or httpx.AsyncClient(
            transport=PublicOnlyTransport(),
            timeout=httpx.Timeout(timeout_seconds),
            follow_redirects=False,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html,application/xhtml+xml,application/pdf,text/plain;q=0.8",
                "Accept-Language": "en",
            },
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    async def read(self, url: str) -> WebPage:
        """The readable content of ``url``. Raises ``UnreadableLinkError``."""
        current = validate_url(url)
        response_url = current
        for _ in range(MAX_REDIRECTS + 1):
            try:
                async with self._client.stream("GET", current) as response:
                    response_url = str(response.url)
                    if response.is_redirect:
                        location = response.headers.get("location")
                        if not location:
                            raise UnreadableLinkError("The link redirects nowhere.")
                        current = validate_url(urljoin(current, location))
                        if _is_login_url(current):
                            raise _sign_in_error(current)
                        continue
                    return await self._page(response, current)
            except UnreadableLinkError:
                raise
            except (httpx.HTTPError, httpcore.ConnectError, OSError) as error:
                raise UnreadableLinkError(_network_message(error)) from error
        raise UnreadableLinkError(f"The link redirects too many times ({response_url}).")

    async def _page(self, response: httpx.Response, url: str) -> WebPage:
        status = response.status_code
        if status in _WALL_STATUSES or _is_login_url(str(response.url)):
            raise _sign_in_error(url)
        if status == 404 or status == 410:
            raise UnreadableLinkError("That page does not exist any more (not found).")
        if status >= 400:
            raise UnreadableLinkError(f"The site answered with an error ({status}).")

        content_type = response.headers.get("content-type", "").split(";")[0].strip().lower()
        body, cut = await self._body(response)
        final_url = str(response.url)

        if content_type == _PDF_TYPE:
            return self._pdf(body, final_url, cut)
        if content_type in _HTML_TYPES or (not content_type and body.lstrip()[:1] == b"<"):
            return self._html(_decode(body, response), final_url, cut)
        if content_type.startswith("text/"):
            return self._plain(_decode(body, response), final_url, cut)
        if content_type in _JSON_TYPES:
            return self._plain(_pretty_json(_decode(body, response)), final_url, cut)
        raise UnreadableLinkError(
            f"That link is a {content_type or 'file'} I cannot read; only web pages, "
            "text, and PDFs can be read."
        )

    async def _body(self, response: httpx.Response) -> tuple[bytes, bool]:
        chunks: list[bytes] = []
        size = 0
        async for chunk in response.aiter_bytes():
            size += len(chunk)
            chunks.append(chunk)
            if size >= self._max_bytes:
                return b"".join(chunks)[: self._max_bytes], True
        return b"".join(chunks), False

    def _html(self, markup: str, url: str, cut: bool) -> WebPage:
        parsed = extract_html(markup)
        body = parsed.body_text
        preview_only = False
        text = body
        if len(body) < MIN_BODY_CHARS:
            # A page built in the browser, or a post shown to visitors as a card: the
            # text a site publishes for link previews is all there is.
            candidates = [parsed.structured_text, parsed.description]
            fallback = max((c for c in candidates if c), key=len, default="")
            if len(fallback) > len(body):
                text, preview_only = fallback, True
        if not text.strip():
            if _is_social_host(url):
                raise _sign_in_error(url)
            raise UnreadableLinkError(
                "The page has no text I can read; it is probably drawn by JavaScript."
            )
        text, truncated = _clip(text, self._max_chars)
        return WebPage(
            url=url,
            title=parsed.title,
            site=parsed.site,
            author=parsed.author,
            published=parsed.published,
            text=text,
            preview_only=preview_only,
            truncated=truncated or cut,
        )

    def _pdf(self, data: bytes, url: str, cut: bool) -> WebPage:
        if cut:
            raise UnreadableLinkError("That PDF is too large to read.")
        try:
            document = read_document_text(data, _PDF_TYPE)
        except Exception as error:  # pypdf raises many types on damaged files
            raise UnreadableLinkError("That PDF could not be read.") from error
        text, truncated = _clip(_tidy("\n\n".join(document.pages)), self._max_chars)
        if not text:
            raise UnreadableLinkError("That PDF has no text layer (it may be a scan).")
        return WebPage(url, None, None, None, None, text, False, truncated)

    def _plain(self, text: str, url: str, cut: bool) -> WebPage:
        clipped, truncated = _clip(_tidy(text), self._max_chars)
        if not clipped:
            raise UnreadableLinkError("The page is empty.")
        return WebPage(url, None, None, None, None, clipped, False, truncated or cut)


# --- Addresses -------------------------------------------------------------------------


def validate_url(url: str) -> str:
    """The URL without its fragment, or ``UnreadableLinkError`` when it is not one the
    reader will fetch: only http(s) on the usual ports, with a host and no credentials."""
    candidate = url.strip()
    if not candidate or len(candidate) > MAX_URL_CHARS:
        raise UnreadableLinkError("That is not a usable link.")
    if "://" not in candidate:
        candidate = f"https://{candidate}"
    parts = urlsplit(candidate)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise UnreadableLinkError("Only web links (http or https) can be read.")
    if parts.username or parts.password:
        raise UnreadableLinkError("Links with a username or password cannot be read.")
    try:
        port = parts.port or (443 if parts.scheme == "https" else 80)
    except ValueError as error:
        raise UnreadableLinkError("That is not a usable link.") from error
    if port not in ALLOWED_PORTS:
        raise UnreadableLinkError("Only standard web ports can be read.")
    return urlunsplit((parts.scheme, parts.netloc, parts.path or "/", parts.query, ""))


def _is_login_url(url: str) -> bool:
    path = urlsplit(url).path.lower()
    return any(marker in path for marker in _LOGIN_PATHS)


_SOCIAL_HOSTS: Final = (
    "linkedin.com",
    "lnkd.in",
    "instagram.com",
    "facebook.com",
    "fb.com",
    "fb.watch",
    "x.com",
    "twitter.com",
    "threads.net",
    "tiktok.com",
    "wa.me",
    "whatsapp.com",
)


def _is_social_host(url: str) -> bool:
    host = (urlsplit(url).hostname or "").lower()
    return any(host == name or host.endswith(f".{name}") for name in _SOCIAL_HOSTS)


def _sign_in_error(url: str) -> UnreadableLinkError:
    site = urlsplit(url).hostname or "that site"
    return UnreadableLinkError(
        f"{site} only shows this page to signed-in people, so it cannot be read from here.",
        needs_sign_in=True,
    )


def _network_message(error: Exception) -> str:
    if isinstance(error, httpx.TimeoutException | httpcore.TimeoutException):
        return "The site took too long to answer."
    text = str(error)
    if "not a public website" in text:
        return "That address is not a public website, so it cannot be read."
    if "did not resolve" in text:
        return "That address does not exist."
    return "The site could not be reached."


# --- Text ------------------------------------------------------------------------------


def _decode(body: bytes, response: httpx.Response) -> str:
    encoding = response.charset_encoding or "utf-8"
    try:
        return body.decode(encoding, errors="replace")
    except LookupError:
        return body.decode("utf-8", errors="replace")


def _pretty_json(text: str) -> str:
    try:
        return json.dumps(json.loads(text), indent=2, ensure_ascii=False)
    except ValueError:
        return text


def _clip(text: str, limit: int) -> tuple[str, bool]:
    if len(text) <= limit:
        return text, False
    cut = text[:limit]
    boundary = max(cut.rfind("\n"), cut.rfind(". "))
    return (cut[: boundary + 1] if boundary > limit // 2 else cut).rstrip(), True


_SPACES = re.compile(r"[ \t\u00a0\u200b]+")


def _tidy(text: str) -> str:
    """Collapses runs of spaces, drops empty and repeated lines."""
    lines: list[str] = []
    for raw in text.splitlines():
        line = _SPACES.sub(" ", raw).strip()
        if line and (not lines or lines[-1] != line):
            lines.append(line)
    return "\n".join(lines)


_SKIPPED: Final = frozenset(
    {"script", "style", "noscript", "template", "svg", "iframe", "nav", "footer", "aside", "form"}
)
_BLOCKS: Final = frozenset(
    {
        "p", "div", "br", "li", "ul", "ol", "tr", "section", "article", "main", "header",
        "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "table", "figcaption",
    }
)  # fmt: skip
_VOID: Final = frozenset({"br", "hr", "img", "input", "meta", "link", "source", "wbr"})


@dataclass(frozen=True, slots=True)
class ParsedPage:
    title: str | None
    site: str | None
    author: str | None
    published: str | None
    description: str
    structured_text: str
    body_text: str


class _PageParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.meta: dict[str, str] = {}
        self.title_parts: list[str] = []
        self.json_ld: list[str] = []
        self._skip_depth = 0
        self._in_title = False
        self._in_json_ld = False
        self._json_buffer: list[str] = []
        self._main_depth = 0
        self._main: list[str] = []
        self._all: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = {name: (value or "") for name, value in attrs}
        if tag == "meta":
            key = (values.get("property") or values.get("name") or "").lower()
            content = values.get("content", "").strip()
            if key and content:
                self.meta.setdefault(key, content)
            return
        if tag == "title":
            self._in_title = True
        if tag == "script" and "ld+json" in values.get("type", "").lower():
            self._in_json_ld = True
            self._json_buffer = []
            return
        if tag in _VOID:
            self._separate(tag)
            return
        if tag in _SKIPPED:
            self._skip_depth += 1
            return
        if self._skip_depth:
            return
        if tag in ("article", "main") or values.get("role") == "main":
            self._main_depth += 1
        self._separate(tag)

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False
        if tag == "script" and self._in_json_ld:
            self._in_json_ld = False
            self.json_ld.append("".join(self._json_buffer))
            return
        if tag in _SKIPPED:
            self._skip_depth = max(0, self._skip_depth - 1)
            return
        if self._skip_depth:
            return
        if tag in ("article", "main") and self._main_depth:
            self._main_depth -= 1
        self._separate(tag)

    def handle_data(self, data: str) -> None:
        if self._in_json_ld:
            self._json_buffer.append(data)
            return
        if self._in_title:
            self.title_parts.append(data)
            return
        if self._skip_depth:
            return
        self._all.append(data)
        if self._main_depth:
            self._main.append(data)

    def _separate(self, tag: str) -> None:
        if tag in _BLOCKS:
            self._all.append("\n")
            if self._main_depth:
                self._main.append("\n")

    def main_text(self) -> str:
        return _tidy("".join(self._main))

    def all_text(self) -> str:
        return _tidy("".join(self._all))


_LD_TEXT_KEYS: Final = ("articleBody", "text", "description")
_LD_TITLE_KEYS: Final = ("headline", "name", "title")


def extract_html(markup: str) -> ParsedPage:
    """The readable parts of an HTML document."""
    parser = _PageParser()
    try:
        parser.feed(markup)
        parser.close()
    except Exception:  # a broken document still yields what was read
        pass

    meta = parser.meta
    nodes = [node for raw in parser.json_ld for node in _ld_nodes(raw)]
    structured = _ld_text(nodes)

    title = (
        _first(meta, "og:title", "twitter:title")
        or _ld_first(nodes, _LD_TITLE_KEYS)
        or _tidy(" ".join(parser.title_parts))
        or None
    )
    description = (
        _first(meta, "og:description", "twitter:description", "description") or ""
    ).strip()
    author = (
        _first(meta, "author", "article:author", "twitter:creator") or _ld_author(nodes) or None
    )
    published = _first(meta, "article:published_time", "date", "pubdate") or _ld_first(
        nodes, ("datePublished", "dateCreated", "uploadDate")
    )

    main = parser.main_text()
    body = main if len(main) >= MIN_BODY_CHARS else parser.all_text()
    return ParsedPage(
        title=title,
        site=_first(meta, "og:site_name", "application-name"),
        author=author,
        published=published,
        description=description,
        structured_text=structured,
        body_text=body,
    )


def _first(meta: Mapping[str, str], *keys: str) -> str | None:
    for key in keys:
        value = meta.get(key)
        if value:
            return _tidy(value)
    return None


def _ld_nodes(raw: str) -> list[Mapping[str, Any]]:
    """The objects of a JSON-LD block, including those inside ``@graph`` and arrays."""
    try:
        document = json.loads(raw)
    except ValueError:
        return []
    found: list[Mapping[str, Any]] = []
    stack: list[Any] = [document]
    while stack:
        item = stack.pop()
        if isinstance(item, list):
            stack.extend(item)
        elif isinstance(item, dict):
            found.append(item)
            graph = item.get("@graph")
            if isinstance(graph, list):
                stack.extend(graph)
    return found


def _ld_first(nodes: list[Mapping[str, Any]], keys: tuple[str, ...]) -> str | None:
    for node in nodes:
        for key in keys:
            value = node.get(key)
            if isinstance(value, str) and value.strip():
                return _tidy(value)
    return None


def _ld_author(nodes: list[Mapping[str, Any]]) -> str | None:
    for node in nodes:
        author = node.get("author")
        if isinstance(author, list) and author:
            author = author[0]
        if isinstance(author, dict):
            name = author.get("name")
            if isinstance(name, str) and name.strip():
                return name.strip()
        elif isinstance(author, str) and author.strip():
            return author.strip()
    return None


def _ld_text(nodes: list[Mapping[str, Any]]) -> str:
    """The longest article body, post text, or description a page declares in JSON-LD."""
    best = ""
    for node in nodes:
        for key in _LD_TEXT_KEYS:
            value = node.get(key)
            if isinstance(value, str):
                text = _plain_from_markup(value)
                if len(text) > len(best):
                    best = text
    return best


def _plain_from_markup(value: str) -> str:
    """Text of a string that may hold HTML (job descriptions often do)."""
    if "<" not in value:
        return _tidy(value)
    parser = _PageParser()
    parser.feed(value)
    parser.close()
    return parser.all_text()
