"""Tracing what a reply claims back to where it came from.

A rule in a prompt asks a model not to invent a price; this module is what makes sure. A
skill marked ``verify: facts`` has every money amount, discount, rating, stock claim, link,
and model number in its reply checked against what the turn actually read: pages, search
results, the user's own words, and the earlier conversation. What cannot be traced is sent
back for correction, and what is still untraced after that never reaches the user.

The checks are deliberately literal. They cannot tell a good recommendation from a bad one,
only that a number or a link came from somewhere, which is the failure that does real harm.
"""

import re
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
from typing import Final
from urllib.parse import urlsplit

# Indian and Western grouping alike: 1,29,999 and 129,999 and 129999.99.
_NUMBER: Final = r"\d{1,3}(?:,\d{2,3})+(?:\.\d+)?|\d+(?:\.\d+)?"
_CURRENCY_BEFORE: Final = r"₹|rs\.?|inr|us\$|\$|usd|€|eur|£|gbp"
_CURRENCY_AFTER: Final = r"rupees?|rs\b\.?|inr\b|/-|bucks|dollars?|euros?|pounds?"
_SCALE: Final = r"lakhs?|lacs?|crores?|cr|thousand|k"
_SCALES: Final = {
    "k": 1_000,
    "thousand": 1_000,
    "lakh": 100_000,
    "lakhs": 100_000,
    "lac": 100_000,
    "lacs": 100_000,
    "crore": 10_000_000,
    "crores": 10_000_000,
    "cr": 10_000_000,
}

_MONEY: Final = re.compile(
    rf"(?:(?:{_CURRENCY_BEFORE})\s*(?P<a>{_NUMBER})(?:\s*(?P<a_scale>{_SCALE})\b)?)"
    rf"|(?:(?<![\w.,])(?P<b>{_NUMBER})\s*(?P<b_scale>{_SCALE})?\s*(?:{_CURRENCY_AFTER}))"
    rf"|(?:(?<![\w.,])(?P<c>{_NUMBER})\s?(?P<c_scale>k|lakhs?|lacs?|crores?)\b)",
    re.IGNORECASE,
)
_ANY_NUMBER: Final = re.compile(rf"(?<![\w.,])(?P<n>{_NUMBER})(?:\s?(?P<s>{_SCALE})\b)?")
_PERCENT: Final = re.compile(r"(\d+(?:\.\d+)?)\s?%")
_RATING: Final = re.compile(r"(\d(?:\.\d)?)\s?(?:/\s?5|out of 5|stars?\b|★|⭐)", re.IGNORECASE)
_URL: Final = re.compile(r"https?://[^\s<>\"')\]]+", re.IGNORECASE)
# Letters and digits in one word: model numbers and specs such as WH-1000XM5, S24, 128GB.
_MODEL_TOKEN: Final = re.compile(
    r"(?<![\w/.-])(?=[\w-]*\d)(?=[\w-]*[a-z])[a-z0-9]+(?:-[a-z0-9]+)*(?![\w/-])", re.IGNORECASE
)
_NOT_A_MODEL: Final = re.compile(
    r"^\d+(?:st|nd|rd|th|am|pm|k|lakh|lakhs|lac|lacs|cr)$", re.IGNORECASE
)
_STOCK_CLAIM: Final = re.compile(
    r"\b(?:in stock|out of stock|sold out|back in stock|currently unavailable|"
    r"available now|only \d+ left|limited stock|free delivery|free shipping|"
    r"deliver(?:y|s|ed)? (?:by|today|tomorrow|in \d+)|ships? (?:by|today|tomorrow|in \d+)|"
    r"lowest price|all[- ]time low|price drop)\b",
    re.IGNORECASE,
)
_APPROXIMATE: Final = re.compile(
    r"(?:about|around|roughly|nearly|almost|approx\.?|~)\s*$", re.IGNORECASE
)
_APPROXIMATE_MARGIN: Final = Decimal("0.02")
_CHECKED_WITH_ATTACHMENTS: Final = frozenset({"price", "link"})
_MAX_DERIVED_FROM: Final = 60

_OUT_OF_STOCK: Final = re.compile(
    r"\b(out of stock|sold out|currently unavailable|not available|notify me|coming soon)\b",
    re.IGNORECASE,
)
_IN_STOCK: Final = re.compile(
    r"\b(in stock|add to cart|add to basket|buy now|available to ship)\b", re.IGNORECASE
)


def to_value(number: str, scale: str | None = None) -> Decimal | None:
    """A written number as a value: ``1,29,999`` and ``1.3 lakh`` compare with ``129999``."""
    try:
        value = Decimal(number.replace(",", ""))
    except InvalidOperation:
        return None
    if scale:
        value *= _SCALES.get(scale.lower(), 1)
    return value.normalize()


def money_values(text: str) -> list[Decimal]:
    """Amounts written as money."""
    values = []
    for match in _MONEY.finditer(text):
        for number, scale in (("a", "a_scale"), ("b", "b_scale"), ("c", "c_scale")):
            if match.group(number):
                value = to_value(match.group(number), match.group(scale))
                if value is not None:
                    values.append(value)
    return values


def all_numbers(text: str) -> set[Decimal]:
    """Every number in a text. A page's text can lose the currency sign beside a price."""
    found = set(money_values(text))
    for match in _ANY_NUMBER.finditer(text):
        value = to_value(match.group("n"), match.group("s"))
        if value is not None:
            found.add(value)
        plain = to_value(match.group("n"))
        if plain is not None:
            found.add(plain)
    return found


def normalize_url(url: str) -> str:
    """A link as compared: no scheme, no ``www``, no fragment, no trailing slash."""
    parts = urlsplit(url.strip().rstrip(".,;:!?"))
    host = parts.netloc.lower().removeprefix("www.")
    path = parts.path.rstrip("/")
    return f"{host}{path}?{parts.query}" if parts.query else f"{host}{path}"


def domain_of(url: str) -> str:
    return urlsplit(url).netloc.lower().removeprefix("www.")


def availability_in(text: str) -> str:
    """What a page says about stock. It comes from the page, never from the model, and a
    page that says both is reported as unknown rather than guessed."""
    out = _OUT_OF_STOCK.search(text) is not None
    available = _IN_STOCK.search(text) is not None
    if out and not available:
        return "out_of_stock"
    if available and not out:
        return "in_stock"
    return "unknown"


def _squeezed(text: str) -> str:
    return re.sub(r"[\s-]+", "", text).lower()


@dataclass(frozen=True, slots=True)
class Source:
    """Something the turn really read. ``url`` is set when it came from one address."""

    kind: str
    text: str
    url: str | None = None
    title: str = ""


@dataclass(slots=True)
class Evidence:
    """Everything a reply may draw on. Tools add to it as they run."""

    sources: list[Source] = field(default_factory=list)
    # Amounts the model reported from a screenshot, which only it can read.
    trusted_amounts: set[Decimal] = field(default_factory=set)

    def add(self, kind: str, text: str, *, url: str | None = None, title: str = "") -> None:
        if text or title:
            self.sources.append(Source(kind=kind, text=text, url=url, title=title))

    def for_url(self, url: str) -> Source | None:
        """The fullest thing read from an address: a page over a search snippet."""
        wanted = normalize_url(url)
        matches = [
            source
            for source in self.sources
            if source.url is not None and normalize_url(source.url) == wanted
        ]
        return max(matches, key=lambda source: len(source.text), default=None)

    def _texts(self) -> Iterator[str]:
        for source in self.sources:
            yield source.title
            yield source.text
            if source.url:
                yield source.url

    def joined(self) -> str:
        return "\n".join(self._texts())

    def numbers(self) -> set[Decimal]:
        return all_numbers(self.joined()) | self.trusted_amounts

    def amounts(self) -> set[Decimal]:
        return set(money_values(self.joined())) | self.trusted_amounts

    def urls(self) -> set[str]:
        return {normalize_url(url) for url in _URL.findall(self.joined())} | {
            normalize_url(source.url) for source in self.sources if source.url
        }


def _derived(amounts: Iterable[Decimal]) -> set[Decimal]:
    """Sums and differences of two known amounts: "₹3,000 cheaper" is arithmetic, not a
    claim, and the model is allowed to do it."""
    known = sorted(amounts)[:_MAX_DERIVED_FROM]
    results: set[Decimal] = set()
    for index, first in enumerate(known):
        for second in known[index + 1 :]:
            results.add((second - first).normalize())
            results.add((first + second).normalize())
    return results


def _derived_percents(amounts: Iterable[Decimal]) -> set[Decimal]:
    """Percentages between two known amounts, rounded, for "12% cheaper"."""
    known = [value for value in sorted(amounts)[:_MAX_DERIVED_FROM] if value > 0]
    results: set[Decimal] = set()
    for first in known:
        for second in known:
            if first < second:
                results.add(((second - first) / second * 100).quantize(Decimal(1)).normalize())
    return results


@dataclass(frozen=True, slots=True)
class Problem:
    """One thing a reply says that nothing supports. ``text`` is how it was written."""

    kind: str
    text: str


def _money_spans(text: str) -> Iterator[tuple[str, int, Decimal]]:
    for match in _MONEY.finditer(text):
        for number, scale in (("a", "a_scale"), ("b", "b_scale"), ("c", "c_scale")):
            if match.group(number):
                value = to_value(match.group(number), match.group(scale))
                if value is not None:
                    yield match.group(0).strip(), match.start(), value


def find_problems(
    reply: str, evidence: Evidence, *, has_attachments: bool = False
) -> list[Problem]:
    """What the reply says that the evidence does not. Empty means every checked detail
    traces back to something the turn read.

    With files attached, only the model can read them, so a spec or a rating may truly be
    in a screenshot, and only prices and links stay checked: a price in a screenshot must
    be reported through ``report_offer``, and its card says where it came from.
    """
    numbers = evidence.numbers()
    amounts = evidence.amounts()
    derived = _derived(amounts)
    source_text = evidence.joined()
    squeezed = _squeezed(source_text)
    urls = evidence.urls()
    problems: list[Problem] = []

    for written, start, value in _money_spans(reply):
        if value in numbers or value in derived:
            continue
        if _APPROXIMATE.search(reply[:start]) and any(
            known and abs(known - value) / known <= _APPROXIMATE_MARGIN for known in numbers
        ):
            continue
        problems.append(Problem("price", written))

    percents = {
        known
        for match in _PERCENT.finditer(source_text)
        if (known := to_value(match.group(1))) is not None
    } | _derived_percents(amounts)
    for match in _PERCENT.finditer(reply):
        percent = to_value(match.group(1))
        if percent is not None and percent not in percents:
            problems.append(Problem("percent", match.group(0)))

    for match in _RATING.finditer(reply):
        rating = to_value(match.group(1))
        if rating is not None and rating not in numbers:
            problems.append(Problem("rating", match.group(0)))

    for url in _URL.findall(reply):
        if normalize_url(url) not in urls:
            problems.append(Problem("link", url.rstrip(".,;:!?")))

    for match in _STOCK_CLAIM.finditer(reply):
        if match.group(0).lower() not in source_text.lower():
            problems.append(Problem("stock", match.group(0)))

    without_links = _URL.sub(" ", reply)
    for match in _MODEL_TOKEN.finditer(without_links):
        token = match.group(0)
        if _NOT_A_MODEL.match(token):
            continue
        if _squeezed(token) not in squeezed:
            problems.append(Problem("model", token))

    found = list(dict.fromkeys(problems))
    if has_attachments:
        return [problem for problem in found if problem.kind in _CHECKED_WITH_ATTACHMENTS]
    return found


_SENTENCE: Final = re.compile(r"(?<=[.!?])\s+")
_LIST_MARK: Final = re.compile(r"^\s*(?:[-*+]\s|\d+[.)]\s)")
REMOVED_NOTE: Final = "I left out details I could not confirm."
NOTHING_LEFT: Final = (
    "I could not confirm the details for this, so I would rather not guess. Send me a "
    "product link or a screenshot and I will check it."
)


def _mentions(text: str, problems: Iterable[Problem]) -> bool:
    return any(problem.text in text for problem in problems)


def remove_problems(reply: str, problems: list[Problem]) -> str:
    """The reply without anything unsupported: the last line of defence, so that what could
    not be traced is gone rather than hedged. A sentence goes whole, and a list item with it,
    because half a claim is worse than none."""
    if not problems:
        return reply
    kept: list[str] = []
    for line in reply.split("\n"):
        if not _mentions(line, problems):
            kept.append(line)
            continue
        if _LIST_MARK.match(line):
            continue
        sentences = [part for part in _SENTENCE.split(line) if not _mentions(part, problems)]
        if sentences:
            kept.append(" ".join(sentences))
    text = re.sub(r"\n{3,}", "\n\n", "\n".join(kept)).strip()
    # A heading or a label whose content has gone says nothing.
    text = re.sub(r"(?m)^\*\*[^*\n]{1,60}\*\*:?\s*$(?=\n\s*(?:\n|\*\*|\Z))", "", text).strip()
    if not re.search(r"\w", text):
        return NOTHING_LEFT
    return f"{text}\n\n{REMOVED_NOTE}"


def correction_message(problems: list[Problem]) -> str:
    """Sent back to the model when its reply fails the check."""
    listed = "; ".join(f"{problem.kind}: {problem.text}" for problem in problems[:12])
    return (
        "[Automatic check, not from the user] These details are not in anything you read in "
        f"this conversation: {listed}. Do not repeat them from memory. Use a tool to find a "
        "source for what matters, and leave out or say you could not confirm the rest, then "
        "write the whole reply again. Do not mention this check."
    )
