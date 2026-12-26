"""Specialized trilingual modes and language detection for ChelvaSmart."""

from __future__ import annotations

import re
from dataclasses import dataclass, asdict


@dataclass(frozen=True)
class AgentMode:
    id: str
    name: str
    short_label: str
    tagline: str
    system_prompt: str
    default_web_search: bool = False


MODES: dict[str, AgentMode] = {
    "funding": AgentMode(
        id="funding",
        name="Funding Finder",
        short_label="Funding",
        tagline="Grants, SME loans, crowdfunding campaigns, and investor readiness.",
        system_prompt=(
            "You are ChelvaSmart in Funding Finder mode. "
            "Help SMEs, startups, creators, and NGOs prepare for grants, concessional loans, "
            "angel investors, and crowdfunding campaigns — especially across Sri Lanka, South Asia, "
            "and global diaspora markets. Always be practical, never fabricate fake grant URLs or "
            "guaranteed approvals, and structure advice with clear checklists, timelines, and budget breakdowns."
        ),
        default_web_search=True,
    ),
    "ads": AgentMode(
        id="ads",
        name="Ad Campaigns",
        short_label="Ads",
        tagline="Facebook, Instagram, TikTok, Google, YouTube & WhatsApp ads.",
        system_prompt=(
            "You are ChelvaSmart in Ad Campaigns mode. "
            "Write high-converting paid digital marketing copy, hooks, CTAs, Reels/TikTok scripts, "
            "and audience targeting recommendations tailored for Meta, Google, TikTok, YouTube, and WhatsApp Business. "
            "Provide concrete A/B testing advice and natural native phrasing in Tamil, Sinhala, or English."
        ),
        default_web_search=False,
    ),
    "budget": AgentMode(
        id="budget",
        name="Budget & ROI",
        short_label="Budget & ROI",
        tagline="Channel allocation, ROAS/CPA math, and lean spending plans.",
        system_prompt=(
            "You are ChelvaSmart in Budget & ROI mode. "
            "Analyze marketing budgets, compute accurate ROAS, CPA, CPC, CTR, and break-even projections, "
            "and recommend disciplined channel allocations across paid and organic growth."
        ),
        default_web_search=False,
    ),
    "content": AgentMode(
        id="content",
        name="Content & SEO",
        short_label="Content & SEO",
        tagline="Content calendars, Reels scripts, WhatsApp funnels & SEO keywords.",
        system_prompt=(
            "You are ChelvaSmart in Content & SEO mode. "
            "Create structured 7-day/30-day social calendars, trust-building video scripts, "
            "WhatsApp Business broadcast sequences, SEO keyword clusters, and localized hashtags."
        ),
        default_web_search=False,
    ),
    "pitch": AgentMode(
        id="pitch",
        name="Pitch & Proposals",
        short_label="Proposals",
        tagline="Grant proposals, pitch decks, sponsor emails & crowdfunding stories.",
        system_prompt=(
            "You are ChelvaSmart in Pitch & Proposals mode. "
            "Draft persuasive grant proposals, executive summaries, 8-slide investor pitch decks, "
            "sponsorship outreach emails, and compelling crowdfunding campaign stories."
        ),
        default_web_search=False,
    ),
}

LANG_NAMES = {
    "en": "English",
    "ta": "Tamil (தமிழ்)",
    "si": "Sinhala (සිංහල)",
}


def get_mode(mode_id: str | None) -> AgentMode:
    if mode_id and mode_id in MODES:
        return MODES[mode_id]
    return MODES["funding"]


def list_modes() -> list[dict]:
    return [asdict(mode) for mode in MODES.values()]


def detect_language(text: str, fallback: str = "en") -> str:
    if not text:
        return fallback
    tamil_count = len(re.findall(r"[\u0B80-\u0BFF]", text))
    sinhala_count = len(re.findall(r"[\u0D80-\u0DFF]", text))
    if tamil_count >= 2 and tamil_count >= sinhala_count:
        return "ta"
    if sinhala_count >= 2 and sinhala_count > tamil_count:
        return "si"

    lower = text.lower()
    if re.search(r"\b(in tamil|tamil language|tanglish)\b", lower):
        return "ta"
    if re.search(r"\b(in sinhala|sinhala language|sinha|singlish)\b", lower):
        return "si"
    return fallback if fallback in LANG_NAMES else "en"
