"""Agent orchestration for ChelvaSmart: language detection, RAG, web search, math, and chat persistence."""

from __future__ import annotations

from app import db
from app.documents import retrieve_relevant_chunks
from app.llm import generate_llm_response
from app.modes import LANG_NAMES, detect_language, get_mode
from app.tools import get_current_time_info, try_safe_math, web_search


async def run_agent(
    conversation_id: str,
    user_message: str,
    mode_id: str = "funding",
    preferred_lang: str = "en",
    use_web_search: bool = False,
    trilingual_pack: bool = False,
    doc_ids: list[str] | None = None,
) -> dict:
    settings = db.get_settings()
    mode = get_mode(mode_id)
    lang = detect_language(user_message, fallback=preferred_lang or settings.get("default_lang", "en"))

    conv = db.get_conversation(conversation_id)
    history = conv["messages"] if conv else []

    # Auto-title new conversations from the first user message
    if conv and len(history) == 0 and conv["title"] in ("New Chat", "New Conversation"):
        title = user_message[:56] + ("…" if len(user_message) > 56 else "")
        db.update_conversation(conversation_id, title=title, mode=mode.id, lang=lang)

    user_msg_record = db.add_message(
        conversation_id=conversation_id,
        role="user",
        content=user_message,
        lang=lang,
    )

    tools_used: list[dict] = []

    # 1. Safe arithmetic check
    math_result = try_safe_math(user_message)
    if math_result:
        tools_used.append({"tool": "calculator", "input": math_result["expression"], "output": math_result["result"]})

    # 2. Time awareness
    time_info = get_current_time_info()

    # 3. Document RAG retrieval (if any documents exist)
    doc_chunks = retrieve_relevant_chunks(user_message, doc_ids=doc_ids or None, top_k=5)
    if doc_chunks:
        files = sorted({c["filename"] for c in doc_chunks})
        tools_used.append({"tool": "documents", "files": files, "chunks": len(doc_chunks)})

    # 4. Optional live web search
    search_results: list[dict] = []
    if use_web_search:
        search_results = await web_search(user_message, max_results=5)
        if search_results:
            tools_used.append({"tool": "web_search", "count": len(search_results)})

    # 5. Build grounded trilingual system prompt
    lang_label = LANG_NAMES.get(lang, "English")
    system_parts = [
        mode.system_prompt,
        f"Primary response language: {lang_label}.",
        f"Default currency: {settings.get('currency', 'LKR')}.",
        f"Current local time in Sri Lanka: {time_info['sri_lanka']}.",
        "Respond in clean, structured Markdown with tables, checklists, and clear next steps.",
    ]

    if trilingual_pack:
        system_parts.append(
            "IMPORTANT: Include the key campaign headline, ad copy, CTA, or summary in ALL THREE languages: English, Tamil (தமிழ்), and Sinhala (සිංහල)."
        )

    if settings.get("business_profile"):
        system_parts.append(f"User Business / Brand Profile:\n{settings['business_profile']}")

    if math_result:
        system_parts.append(f"Exact Calculator Result: {math_result['expression']} = {math_result['result']}")

    if doc_chunks:
        snippets = "\n\n".join(
            f"[Document: {c['filename']}]\n{c['content']}" for c in doc_chunks
        )
        system_parts.append(f"Relevant Uploaded Document Excerpts:\n{snippets}")

    if search_results:
        web_text = "\n".join(
            f"- {r['title']} ({r['url']}): {r['snippet']}" for r in search_results
        )
        system_parts.append(f"Live Web Search Results (cite links accurately):\n{web_text}")

    system_prompt = "\n\n".join(system_parts)

    reply_text, provider_label = await generate_llm_response(
        settings=settings,
        system_prompt=system_prompt,
        history=history,
        user_message=user_message,
        mode_id=mode.id,
        lang=lang,
        trilingual_pack=trilingual_pack,
        math_result=math_result,
        doc_chunks=doc_chunks,
        search_results=search_results,
    )

    assistant_msg_record = db.add_message(
        conversation_id=conversation_id,
        role="assistant",
        content=reply_text,
        lang=lang,
        provider=provider_label,
        tools_used=tools_used,
    )

    updated_conv = db.get_conversation(conversation_id)
    return {
        "conversation_id": conversation_id,
        "conversation_title": updated_conv["title"] if updated_conv else "New Chat",
        "mode": mode.id,
        "detected_lang": lang,
        "provider": provider_label,
        "user_message": user_msg_record,
        "assistant_message": assistant_msg_record,
        "tools_used": tools_used,
    }
