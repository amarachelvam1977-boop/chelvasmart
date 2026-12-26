"""Built-in tools for ChelvaSmart: safe AST math, ROI calculator, web search, and Sri Lanka time."""

from __future__ import annotations

import ast
import operator
import re
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

import httpx
from bs4 import BeautifulSoup

SAFE_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}

CURRENCY_SYMBOLS = {
    "LKR": "Rs. ",
    "USD": "$",
    "INR": "₹",
    "GBP": "£",
}


def format_money(amount: float, currency: str = "LKR") -> str:
    sym = CURRENCY_SYMBOLS.get(currency, f"{currency} ")
    return f"{sym}{round(amount):,}"


def _eval_node(node: ast.AST) -> float:
    if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
        return float(node.value)
    if isinstance(node, ast.BinOp) and type(node.op) in SAFE_OPS:
        left = _eval_node(node.left)
        right = _eval_node(node.right)
        if isinstance(node.op, ast.Pow) and abs(right) > 12:
            raise ValueError("Exponent too large")
        return float(SAFE_OPS[type(node.op)](left, right))
    if isinstance(node, ast.UnaryOp) and type(node.op) in SAFE_OPS:
        return float(SAFE_OPS[type(node.op)](_eval_node(node.operand)))
    raise ValueError("Unsupported math expression")


def try_safe_math(text: str) -> dict | None:
    cleaned = text.strip().lstrip("=").strip()
    if not cleaned or len(cleaned) > 80:
        return None
    if not re.fullmatch(r"[0-9+\-*/().%\s]+", cleaned):
        return None
    if not re.search(r"[+\-*/%]", cleaned):
        return None
    try:
        tree = ast.parse(cleaned, mode="eval")
        result = _eval_node(tree.body)
        return {"expression": cleaned, "result": round(result, 4)}
    except Exception:
        return None


def compute_budget_plan(
    budget: float,
    currency: str = "LKR",
    goal: str = "sales",
    cpc: float = 45.0,
    avg_order_value: float = 4500.0,
    meta_pct: float = 40.0,
    google_pct: float = 25.0,
    tiktok_pct: float = 20.0,
    content_pct: float = 15.0,
) -> dict:
    budget = max(0.0, float(budget))
    cpc = max(0.01, float(cpc))
    avg_order_value = max(0.01, float(avg_order_value))

    lead_rate = {"leads": 0.11, "funding": 0.06, "awareness": 0.04}.get(goal, 0.08)
    close_rate = {"funding": 0.28, "sales": 0.25}.get(goal, 0.18)

    clicks = round(budget / cpc)
    leads = round(clicks * lead_rate)
    conversions = round(leads * close_rate)
    projected_revenue = round(conversions * avg_order_value, 2)
    roas = round((projected_revenue / budget), 2) if budget > 0 else 0.0
    cpa = round((budget / conversions), 2) if conversions > 0 else 0.0

    return {
        "currency": currency,
        "budget": budget,
        "goal": goal,
        "allocations": {
            "meta": {"pct": meta_pct, "amount": round(budget * meta_pct / 100, 2)},
            "google": {"pct": google_pct, "amount": round(budget * google_pct / 100, 2)},
            "tiktok": {"pct": tiktok_pct, "amount": round(budget * tiktok_pct / 100, 2)},
            "content": {"pct": content_pct, "amount": round(budget * content_pct / 100, 2)},
        },
        "total_pct": round(meta_pct + google_pct + tiktok_pct + content_pct, 2),
        "metrics": {
            "clicks": clicks,
            "leads": leads,
            "conversions": conversions,
            "projected_revenue": projected_revenue,
            "roas": roas,
            "cpa": cpa,
        },
    }


def get_current_time_info() -> dict:
    utc_now = datetime.now(timezone.utc)
    try:
        lk_now = utc_now.astimezone(ZoneInfo("Asia/Colombo"))
        lk_str = lk_now.strftime("%Y-%m-%d %H:%M %Z")
    except Exception:
        lk_str = utc_now.strftime("%Y-%m-%d %H:%M UTC")
    return {"utc": utc_now.isoformat(), "sri_lanka": lk_str}


async def web_search(query: str, max_results: int = 5) -> list[dict]:
    """Perform lightweight live search via DuckDuckGo HTML endpoint."""
    url = "https://html.duckduckgo.com/html/"
    headers = {
        "User-Agent": (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
        )
    }
    try:
        async with httpx.AsyncClient(timeout=10.0, follow_redirects=True) as client:
            resp = await client.post(url, data={"q": query}, headers=headers)
            resp.raise_for_status()
    except Exception:
        return []

    soup = BeautifulSoup(resp.text, "html.parser")
    results: list[dict] = []
    for item in soup.select(".result"):
        link_el = item.select_one(".result__a")
        if not link_el:
            continue
        title = link_el.get_text(" ", strip=True)
        href = link_el.get("href", "").strip()
        snippet_el = item.select_one(".result__snippet")
        snippet = snippet_el.get_text(" ", strip=True) if snippet_el else ""
        if title and href:
            results.append({"title": title, "url": href, "snippet": snippet})
        if len(results) >= max_results:
            break
    return results
