"""Configuration and runtime settings management for ChelvaSmart server."""

from __future__ import annotations

import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.getenv("CHELVASMART_DATA_DIR", str(BASE_DIR / "data")))
UPLOAD_DIR = DATA_DIR / "uploads"
DB_PATH = DATA_DIR / "chelvasmart.db"

load_dotenv(BASE_DIR / ".env")

DATA_DIR.mkdir(parents=True, exist_ok=True)
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_PROVIDERS = {"auto", "gemini", "openai", "ollama", "smart"}
ALLOWED_CURRENCIES = {"LKR", "USD", "INR", "GBP"}
ALLOWED_LANGS = {"en", "ta", "si"}


def get_cors_origins() -> list[str]:
    raw = os.getenv("CORS_ORIGINS", "*").strip()
    if not raw or raw == "*":
        return ["*"]
    return [o.strip() for o in raw.split(",") if o.strip()]


def default_settings() -> dict[str, str]:
    provider = os.getenv("CHELVASMART_PROVIDER", "auto").strip().lower() or "auto"
    if provider not in ALLOWED_PROVIDERS:
        provider = "auto"

    currency = os.getenv("CHELVASMART_CURRENCY", "LKR").strip().upper() or "LKR"
    if currency not in ALLOWED_CURRENCIES:
        currency = "LKR"

    return {
        "provider": provider,
        "currency": currency,
        "default_lang": os.getenv("CHELVASMART_DEFAULT_LANG", "en").strip().lower() or "en",
        "gemini_api_key": os.getenv("GEMINI_API_KEY", "").strip(),
        "gemini_model": os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash",
        "openai_api_key": os.getenv("OPENAI_API_KEY", "").strip(),
        "openai_base_url": os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").strip().rstrip("/"),
        "openai_model": os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip() or "gpt-4o-mini",
        "ollama_base_url": os.getenv("OLLAMA_BASE_URL", "http://localhost:11434").strip().rstrip("/"),
        "ollama_model": os.getenv("OLLAMA_MODEL", "llama3.2").strip() or "llama3.2",
        "temperature": os.getenv("CHELVASMART_TEMPERATURE", "0.7").strip() or "0.7",
        "business_profile": os.getenv("CHELVASMART_BUSINESS_PROFILE", "").strip(),
        "agent_name": "ChelvaSmart",
    }


def mask_secret(value: str) -> str:
    if not value:
        return ""
    if len(value) <= 8:
        return "••••"
    return f"{value[:4]}••••{value[-4:]}"


def resolve_active_provider(settings: dict[str, str]) -> str:
    pref = (settings.get("provider") or "auto").lower()
    if pref not in ALLOWED_PROVIDERS:
        pref = "auto"

    if pref == "smart":
        return "smart"
    if pref == "gemini":
        return "gemini" if settings.get("gemini_api_key") else "smart"
    if pref == "openai":
        return "openai" if settings.get("openai_api_key") else "smart"
    if pref == "ollama":
        return "ollama"

    # auto resolution
    if settings.get("gemini_api_key"):
        return "gemini"
    if settings.get("openai_api_key"):
        return "openai"
    return "smart"


def public_settings(settings: dict[str, str]) -> dict:
    active = resolve_active_provider(settings)
    active_model = {
        "gemini": settings.get("gemini_model", "gemini-2.5-flash"),
        "openai": settings.get("openai_model", "gpt-4o-mini"),
        "ollama": settings.get("ollama_model", "llama3.2"),
        "smart": "chelvasmart-local-trilingual",
    }.get(active, "chelvasmart-local-trilingual")

    try:
        temp = float(settings.get("temperature", "0.7"))
    except ValueError:
        temp = 0.7

    return {
        "agent_name": settings.get("agent_name", "ChelvaSmart"),
        "provider": settings.get("provider", "auto"),
        "active_provider": active,
        "active_model": active_model,
        "currency": settings.get("currency", "LKR"),
        "default_lang": settings.get("default_lang", "en"),
        "has_gemini_key": bool(settings.get("gemini_api_key")),
        "gemini_api_key_masked": mask_secret(settings.get("gemini_api_key", "")),
        "gemini_model": settings.get("gemini_model", "gemini-2.5-flash"),
        "has_openai_key": bool(settings.get("openai_api_key")),
        "openai_api_key_masked": mask_secret(settings.get("openai_api_key", "")),
        "openai_base_url": settings.get("openai_base_url", "https://api.openai.com/v1"),
        "openai_model": settings.get("openai_model", "gpt-4o-mini"),
        "ollama_base_url": settings.get("ollama_base_url", "http://localhost:11434"),
        "ollama_model": settings.get("ollama_model", "llama3.2"),
        "temperature": max(0.0, min(2.0, temp)),
        "business_profile": settings.get("business_profile", ""),
    }
