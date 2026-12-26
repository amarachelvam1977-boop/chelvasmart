"""Multi-provider LLM runner (Gemini, OpenAI-compatible, Ollama, and Smart trilingual fallback)."""

from __future__ import annotations

import re

import httpx

from app.config import resolve_active_provider
from app.tools import format_money


def _detect_currency(text: str, default: str = "LKR") -> str:
    if re.search(r"\$|\busd\b", text, re.I):
        return "USD"
    if re.search(r"₹|\binr\b", text, re.I):
        return "INR"
    if re.search(r"£|\bgbp\b", text, re.I):
        return "GBP"
    if re.search(r"\blkr\b|rs\.?", text, re.I):
        return "LKR"
    return default


def _extract_numbers(text: str) -> list[float]:
    cleaned = text.replace(",", "")
    nums = []
    for raw in re.findall(r"\d+(?:\.\d+)?", cleaned):
        try:
            v = float(raw)
            if v > 0:
                nums.append(v)
        except ValueError:
            pass
    return nums


def _trilingual_pack_block() -> str:
    return (
        "\n\n---\n### Trilingual Ad & WhatsApp Copy Pack (3-Lang Pack)\n\n"
        "**English**\n"
        "> Turn your idea into steady sales! Get trusted quality, fast island-wide delivery & dedicated support. Message us on WhatsApp today to claim your launch offer.\n\n"
        "**தமிழ் (Tamil)**\n"
        "> உங்கள் கனவுத் தயாரிப்பை நம்பிக்கையுடன் தொடங்குங்கள்! சிறந்த தரம், விரைவான டெலிவரி மற்றும் சலுகை விலைகள். இன்றே WhatsApp மூலம் எங்களைத் தொடர்பு கொள்ளுங்கள்!\n\n"
        "**සිංහල (Sinhala)**\n"
        "> ඔබේ ව්‍යාපාරය විශ්වාසයෙන් ඉදිරියට ගෙන යන්න! උසස් ප්‍රමිතිය, ඉක්මන් බෙදාහැරීම සහ විශේෂ දීමනා. අදම WhatsApp හරහා අපව සම්බන්ධ කරගන්න!"
    )


def generate_smart_fallback(
    message: str,
    mode_id: str,
    lang: str,
    currency: str,
    trilingual_pack: bool,
    math_result: dict | None,
    doc_chunks: list[dict],
    search_results: list[dict],
) -> str:
    cur = _detect_currency(message, currency or "LKR")
    lower = message.lower()
    nums = _extract_numbers(message)

    if math_result:
        if lang == "ta":
            body = (
                f"### கணக்கீட்டு முடிவு\n"
                f"- **சமன்பாடு:** `{math_result['expression']}`\n"
                f"- **விடை:** **{math_result['result']:,}**"
            )
        elif lang == "si":
            body = (
                f"### ගණනය කිරීමේ ප්‍රතිඵලය\n"
                f"- **ගණනය:** `{math_result['expression']}`\n"
                f"- **පිළිතුර:** **{math_result['result']:,}**"
            )
        else:
            body = (
                f"### Calculation Result\n"
                f"- **Expression:** `{math_result['expression']}`\n"
                f"- **Result:** **{math_result['result']:,}**"
            )
    elif re.search(r"(roas|roi|return|spend|revenue|profit|லாபம்|வருவாய்|ආදායම|ලාභය)", lower) and len(nums) >= 2:
        spend = min(nums[0], nums[1])
        revenue = max(nums[0], nums[1])
        roas = revenue / spend
        net = revenue - spend
        margin = round((net / revenue) * 100, 1)
        if lang == "ta":
            body = (
                f"### ROAS & லாபப் பகுப்பாய்வு\n\n"
                f"| அளவுகோல் | மதிப்பு |\n|---|---|\n"
                f"| விளம்பரச் செலவு | {format_money(spend, cur)} |\n"
                f"| மொத்த வருவாய் | {format_money(revenue, cur)} |\n"
                f"| நிகர வேறுபாடு | **{format_money(net, cur)}** |\n"
                f"| ROAS | **{roas:.2f}x** ({margin}%) |"
            )
        elif lang == "si":
            body = (
                f"### ROAS සහ ලාභ විශ්ලේෂණය\n\n"
                f"| මිනුම | අගය |\n|---|---|\n"
                f"| දැන්වීම් වියදම | {format_money(spend, cur)} |\n"
                f"| මුළු ආදායම | {format_money(revenue, cur)} |\n"
                f"| ශුද්ධ වෙනස | **{format_money(net, cur)}** |\n"
                f"| ROAS | **{roas:.2f}x** ({margin}%) |"
            )
        else:
            body = (
                f"### ROAS & Profit Snapshot\n\n"
                f"| Metric | Value |\n|---|---|\n"
                f"| Ad Spend | {format_money(spend, cur)} |\n"
                f"| Revenue Generated | {format_money(revenue, cur)} |\n"
                f"| Gross Return | **{format_money(net, cur)}** |\n"
                f"| ROAS | **{roas:.2f}x** ({margin}% return share) |"
            )
    elif mode_id == "budget" or re.search(r"(budget|split|allocat|பட்ஜெட்|අයවැය)", lower):
        total = next((n for n in nums if n >= 1000), 1000.0 if cur == "USD" else 150000.0)
        est_cpc = 0.35 if cur == "USD" else 0.45 if cur == "GBP" else 12.0 if cur == "INR" else 45.0
        clicks = round(total / est_cpc)
        leads = round(clicks * 0.08)
        body = (
            f"### Recommended Channel Allocation ({format_money(total, cur)})\n\n"
            f"| Channel | Share | Allocation |\n|---|---|---|\n"
            f"| **Meta (Facebook / Instagram)** | 40% | {format_money(total * 0.40, cur)} |\n"
            f"| **Google Search & YouTube** | 25% | {format_money(total * 0.25, cur)} |\n"
            f"| **TikTok & Short Video** | 20% | {format_money(total * 0.20, cur)} |\n"
            f"| **Content & Retargeting** | 15% | {format_money(total * 0.15, cur)} |\n\n"
            f"- **Est. Clicks:** ~{clicks:,} (CPC ≈ {format_money(est_cpc, cur)})\n"
            f"- **Est. Leads (8%):** ~{leads:,}"
        )
    elif mode_id == "funding" or re.search(r"(fund|grant|loan|crowdfund|investor|நிதி|மானியம்|අරමුදල්|ප්‍රදාන)", lower):
        target = next((n for n in nums if n >= 10000), 5000.0 if cur == "USD" else 500000.0)
        if lang == "ta":
            body = (
                f"### நிதி திரட்டல் & மானியத் தயார்நிலைத் திட்டம் ({format_money(target, cur)})\n\n"
                f"- **வங்கி & SME கடன்கள்:** சலுகை வட்டி வணிகக் கடன்கள் மற்றும் தொழில்நுட்ப மேம்பாட்டு திட்டங்கள்\n"
                f"- **அரசு / NGO மானியங்கள்:** இளைஞர், பெண்கள், ஏற்றுமதி மற்றும் விவசாய திட்டங்கள்\n"
                f"- **Crowdfunding:** 30-நாள் ஆதரவாளர் மற்றும் diaspora பிரச்சாரம்\n"
                f"- **நிதிப் பயன்பாடு:** 40% தயாரிப்பு · 35% டிஜிட்டல் மார்க்கெட்டிங் · 25% செயல்பாட்டு இருப்பு"
            )
        elif lang == "si":
            body = (
                f"### අරමුදල් සොයාගැනීමේ සැලැස්ම ({format_money(target, cur)})\n\n"
                f"- **SME බැංකු සහන ණය:** කුඩා හා මධ්‍ය පරිමාණ ව්‍යාපාර සඳහා ප්‍රාග්ධන ආධාර\n"
                f"- **රාජ්‍ය / NGO ප්‍රදාන:** තරුණ, කාන්තා සහ ඩිජිටල් අපනයන වැඩසටහන්\n"
                f"- **Crowdfunding:** දින 30ක ආධාරකරු ව්‍යාපාරය\n"
                f"- **අරමුදල් බෙදීම:** 40% නිෂ්පාදන · 35% ඩිජිටල් අලෙවිකරණය · 25% මෙහෙයුම් සංචිතය"
            )
        else:
            body = (
                f"### Funding Readiness & Growth Roadmap ({format_money(target, cur)})\n\n"
                f"#### 1. Priority Funding Channels\n"
                f"- **SME Concessional Loans:** Working capital & digital-upgrade credit facilities\n"
                f"- **Grants & Development Programs:** Non-dilutive funding for youth, women-led, eco, or export SMEs\n"
                f"- **Crowdfunding & Pre-Orders:** 30-day sprint to validate demand and fund your first ad cycle\n\n"
                f"#### 2. Recommended Use of Funds\n"
                f"- **40%** Product / inventory / platform delivery\n"
                f"- **35%** Performance digital marketing & trilingual creatives\n"
                f"- **25%** Operations & contingency reserve"
            )
    elif mode_id == "ads" or re.search(r"(ad\b|ads\b|facebook|meta|instagram|tiktok|whatsapp|விளம்பரம்|දැන්වීම්)", lower):
        body = (
            "### High-Converting Ad Pack (Meta, Instagram & TikTok)\n\n"
            "#### Variant 1 — Problem / Solution\n"
            "- **Hook:** Tired of overpaying for slow service? Switch to smarter, faster results.\n"
            "- **CTA:** *Send WhatsApp Message to claim your launch offer.*\n\n"
            "#### Variant 2 — 15-Second Reels / TikTok Script\n"
            "1. **0–3s:** Pattern-interrupt hook calling out the customer pain point.\n"
            "2. **3–10s:** Quick proof shots + 3 crisp benefit captions.\n"
            "3. **10–15s:** Clear WhatsApp / DM CTA."
        )
    elif mode_id == "content":
        body = (
            "### 7-Day Content & SEO Growth Plan\n\n"
            "- **Mon:** Reel solving 1 common customer problem\n"
            "- **Tue:** Carousel — 3 mistakes costing local businesses sales\n"
            "- **Wed:** Story poll (EN / தமிழ் / සිංහල preference)\n"
            "- **Thu:** Behind-the-scenes quality proof\n"
            "- **Fri:** Customer review + WhatsApp CTA\n"
            "- **Sat:** Weekend bundle or funding milestone update\n"
            "- **Sun:** Quick funding/marketing tip"
        )
    else:
        body = (
            "### Executive Proposal & 8-Slide Pitch Framework\n\n"
            "1. Vision & one-line promise\n"
            "2. Problem & target customer pain\n"
            "3. Solution & clear offer\n"
            "4. Market opportunity (local + diaspora)\n"
            "5. Traction & social proof\n"
            "6. Digital marketing funnel (CAC / LTV / ROAS)\n"
            "7. Team & execution plan\n"
            "8. Funding Ask, timeline & measurable milestones"
        )

    if doc_chunks:
        excerpts = "\n".join(
            f"- **{c['filename']}**: {c['content'][:220].replace(chr(10), ' ')}…"
            for c in doc_chunks[:3]
        )
        body += f"\n\n### Matched Excerpts from Your Uploaded Documents\n{excerpts}"

    if search_results:
        links = "\n".join(
            f"- [{r['title']}]({r['url']}) — {r['snippet'][:140]}"
            for r in search_results[:4]
        )
        body += f"\n\n### Live Web Sources\n{links}"

    if trilingual_pack:
        body += _trilingual_pack_block()

    return body


async def call_gemini(
    settings: dict[str, str],
    system_prompt: str,
    history: list[dict],
    user_message: str,
) -> tuple[str, str]:
    api_key = settings.get("gemini_api_key", "").strip()
    model = settings.get("gemini_model", "gemini-2.5-flash").strip() or "gemini-2.5-flash"
    temperature = float(settings.get("temperature", "0.7") or 0.7)

    contents = []
    for m in history[-10:]:
        role = "model" if m["role"] == "assistant" else "user"
        contents.append({"role": role, "parts": [{"text": m["content"]}]})
    contents.append({"role": "user", "parts": [{"text": user_message}]})

    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model}:generateContent?key={api_key}"
    )
    payload = {
        "system_instruction": {"parts": [{"text": system_prompt}]},
        "contents": contents,
        "generationConfig": {"temperature": max(0.0, min(2.0, temperature))},
    }
    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(url, json=payload)
        resp.raise_for_status()
        data = resp.json()

    text = "".join(
        p.get("text", "")
        for p in data.get("candidates", [{}])[0].get("content", {}).get("parts", [])
    ).strip()
    return text or "No response returned by Gemini.", f"Gemini ({model})"


async def call_openai_compat(
    settings: dict[str, str],
    system_prompt: str,
    history: list[dict],
    user_message: str,
) -> tuple[str, str]:
    api_key = settings.get("openai_api_key", "").strip()
    base = settings.get("openai_base_url", "https://api.openai.com/v1").rstrip("/")
    model = settings.get("openai_model", "gpt-4o-mini").strip() or "gpt-4o-mini"
    temperature = float(settings.get("temperature", "0.7") or 0.7)

    messages = [{"role": "system", "content": system_prompt}]
    for m in history[-10:]:
        messages.append({"role": m["role"], "content": m["content"]})
    messages.append({"role": "user", "content": user_message})

    async with httpx.AsyncClient(timeout=45.0) as client:
        resp = await client.post(
            f"{base}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={"model": model, "messages": messages, "temperature": temperature},
        )
        resp.raise_for_status()
        data = resp.json()

    text = (data.get("choices", [{}])[0].get("message", {}).get("content") or "").strip()
    return text or "No response returned by API.", model


async def call_ollama(
    settings: dict[str, str],
    system_prompt: str,
    history: list[dict],
    user_message: str,
) -> tuple[str, str]:
    base = settings.get("ollama_base_url", "http://localhost:11434").rstrip("/")
    model = settings.get("ollama_model", "llama3.2").strip() or "llama3.2"

    messages = [{"role": "system", "content": system_prompt}]
    for m in history[-10:]:
        messages.append({"role": m["role"], "content": m["content"]})
    messages.append({"role": "user", "content": user_message})

    async with httpx.AsyncClient(timeout=60.0) as client:
        resp = await client.post(
            f"{base}/api/chat",
            json={"model": model, "messages": messages, "stream": False},
        )
        resp.raise_for_status()
        data = resp.json()

    text = (data.get("message", {}).get("content") or "").strip()
    return text or "No response returned by Ollama.", f"Ollama ({model})"


async def generate_llm_response(
    settings: dict[str, str],
    system_prompt: str,
    history: list[dict],
    user_message: str,
    mode_id: str,
    lang: str,
    trilingual_pack: bool,
    math_result: dict | None,
    doc_chunks: list[dict],
    search_results: list[dict],
) -> tuple[str, str]:
    active = resolve_active_provider(settings)

    if active == "gemini":
        return await call_gemini(settings, system_prompt, history, user_message)
    if active == "openai":
        return await call_openai_compat(settings, system_prompt, history, user_message)
    if active == "ollama":
        return await call_ollama(settings, system_prompt, history, user_message)

    text = generate_smart_fallback(
        message=user_message,
        mode_id=mode_id,
        lang=lang,
        currency=settings.get("currency", "LKR"),
        trilingual_pack=trilingual_pack,
        math_result=math_result,
        doc_chunks=doc_chunks,
        search_results=search_results,
    )
    return text, "ChelvaSmart Server"


async def test_connection(settings: dict[str, str]) -> dict:
    active = resolve_active_provider(settings)
    if active == "smart":
        return {
            "ok": True,
            "provider": "smart",
            "message": "Built-in Smart Server Mode is active and ready (no API key needed).",
        }
    try:
        _, label = await generate_llm_response(
            settings=settings,
            system_prompt="Reply with exactly OK.",
            history=[],
            user_message="Ping",
            mode_id="funding",
            lang="en",
            trilingual_pack=False,
            math_result=None,
            doc_chunks=[],
            search_results=[],
        )
        return {"ok": True, "provider": label, "message": f"Connected successfully via {label}."}
    except Exception as exc:
        return {"ok": False, "provider": active, "message": f"Connection failed: {exc}"}
