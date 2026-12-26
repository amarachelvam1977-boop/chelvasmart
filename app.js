/**
 * ChelvaSmart Frontend Controller
 * Manages trilingual UI, chat history, Markdown rendering, voice input/output,
 * document attachments, Budget & ROI Planner, and settings persistence.
 */
(function () {
  const STORAGE_KEY = "chelvasmart_state_v1";

  const DEFAULT_SETTINGS = {
    serverUrl: "",
    provider: "smart",
    currency: "LKR",
    geminiKey: "",
    geminiModel: "gemini-2.5-flash",
    openaiKey: "",
    openaiModel: "gpt-4o-mini",
    openaiBase: "https://api.openai.com/v1",
    businessProfile: "",
  };

  let state = {
    lang: "en",
    theme: "light",
    mode: "funding",
    trilingualPack: false,
    useWebSearch: false,
    serverBase: "",
    serverConnected: false,
    serverInfo: null,
    activeConvId: null,
    conversations: [],
    docs: [],
    settings: { ...DEFAULT_SETTINGS },
    isSending: false,
  };

  function apiBase() {
    if (state.settings.serverUrl && state.settings.serverUrl.trim()) {
      return state.settings.serverUrl.trim().replace(/\/+$/, "");
    }
    return state.serverBase || "";
  }

  async function probeServer(explicitUrl) {
    const isGitHubPages = /github\.io$/i.test(window.location.hostname || "");
    const candidate = (explicitUrl !== undefined ? explicitUrl : state.settings.serverUrl || "").trim().replace(/\/+$/, "");
    const target = candidate || (!isGitHubPages && window.location.protocol.startsWith("http") ? window.location.origin : "");
    if (!target) {
      state.serverConnected = false;
      state.serverBase = "";
      state.serverInfo = null;
      syncServerUi();
      return false;
    }
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(`${target}/api/health`, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error("not ok");
      const data = await res.json();
      if (data && data.status === "ok" && data.server === "chelvasmart") {
        state.serverConnected = true;
        state.serverBase = target;
        state.serverInfo = data;
        syncServerUi();
        await syncFromServer();
        return true;
      }
    } catch (_) {
      // Quiet fallback to Browser Mode when no server is running
    }
    state.serverConnected = false;
    state.serverBase = "";
    state.serverInfo = null;
    syncServerUi();
    return false;
  }

  function syncServerUi() {
    const webBtn = $("web-search-toggle");
    if (webBtn) {
      webBtn.hidden = !state.serverConnected;
    }
    renderProviderPill();
  }

  async function syncFromServer() {
    if (!state.serverConnected) return;
    try {
      const [docsRes, convsRes] = await Promise.all([
        fetch(`${apiBase()}/api/documents`),
        fetch(`${apiBase()}/api/conversations`),
      ]);
      if (docsRes.ok) {
        const docsJson = await docsRes.json();
        state.docs = (docsJson.documents || []).map((d) => ({
          id: d.id,
          name: d.filename,
          content: d.summary_preview || "",
          charCount: d.char_count || 0,
          serverDoc: true,
        }));
        renderDocs();
      }
      if (convsRes.ok) {
        const convsJson = await convsRes.json();
        state.conversations = (convsJson.conversations || []).map((c) => ({
          id: c.id,
          title: c.title,
          mode: c.mode,
          lang: c.lang,
          updatedAt: c.updated_at,
          messages: [],
          serverConv: true,
          loaded: false,
        }));
        renderConversations();
      }
    } catch (_) {
      // Keep current view if sync momentarily fails
    }
  }

  // ---------- Persistence ----------
  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      state = {
        ...state,
        lang: parsed.lang || "en",
        theme: parsed.theme || "light",
        mode: parsed.mode || "funding",
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        docs: Array.isArray(parsed.docs) ? parsed.docs : [],
        settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      };
    } catch (_) {
      // Ignore corrupt localStorage gracefully
    }
  }

  function saveState() {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          lang: state.lang,
          theme: state.theme,
          mode: state.mode,
          conversations: state.conversations.slice(0, 60),
          docs: state.docs.slice(0, 20),
          settings: state.settings,
        })
      );
    } catch (_) {
      showToast("Storage full — consider removing old documents or chats.");
    }
  }

  // ---------- Helpers ----------
  const $ = (id) => document.getElementById(id);

  function t() {
    return window.CHELVA_I18N[state.lang] || window.CHELVA_I18N.en;
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function showToast(msg) {
    const container = $("toast-container");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.2s";
      setTimeout(() => el.remove(), 220);
    }, 2600);
  }

  function uid() {
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  // ---------- Safe Markdown Renderer ----------
  function inlineMd(escaped) {
    return escaped
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*]+)\*(?!\*)/g, "$1<em>$2</em>")
      .replace(
        /\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g,
        '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
      );
  }

  function renderMarkdown(raw) {
    if (!raw) return "";
    // Protect fenced code blocks
    const codeBlocks = [];
    const withTokens = String(raw).replace(/```([\w-]*)\n([\s\S]*?)```/g, (_, _lang, code) => {
      const idx = codeBlocks.push(`<pre><code>${escapeHtml(code.trimEnd())}</code></pre>`) - 1;
      return `\n@@CODE_${idx}@@\n`;
    });

    const lines = withTokens.split("\n");
    const out = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      const codeMatch = trimmed.match(/^@@CODE_(\d+)@@$/);
      if (codeMatch) {
        out.push(codeBlocks[Number(codeMatch[1])]);
        i++;
        continue;
      }

      if (/^---+$/.test(trimmed)) {
        out.push("<hr />");
        i++;
        continue;
      }

      // Headings
      const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (hMatch) {
        const level = Math.min(4, Math.max(2, hMatch[1].length));
        out.push(`<h${level}>${inlineMd(escapeHtml(hMatch[2]))}</h${level}>`);
        i++;
        continue;
      }

      // Markdown tables
      if (trimmed.includes("|") && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]+\s*$/.test(lines[i + 1])) {
        const headers = trimmed
          .replace(/^\||\|$/g, "")
          .split("|")
          .map((c) => `<th>${inlineMd(escapeHtml(c.trim()))}</th>`)
          .join("");
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].trim().includes("|")) {
          const cells = lines[i]
            .trim()
            .replace(/^\||\|$/g, "")
            .split("|")
            .map((c) => `<td>${inlineMd(escapeHtml(c.trim()))}</td>`)
            .join("");
          rows.push(`<tr>${cells}</tr>`);
          i++;
        }
        out.push(`<table><thead><tr>${headers}</tr></thead><tbody>${rows.join("")}</tbody></table>`);
        continue;
      }

      // Blockquote
      if (trimmed.startsWith(">")) {
        const quoteLines = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          quoteLines.push(inlineMd(escapeHtml(lines[i].trim().replace(/^>\s?/, ""))));
          i++;
        }
        out.push(`<blockquote>${quoteLines.join("<br />")}</blockquote>`);
        continue;
      }

      // Unordered list (including checkboxes)
      if (/^[-*]\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
          let content = lines[i].trim().replace(/^[-*]\s+/, "");
          if (/^\[ \]\s+/.test(content)) {
            content = "☐ " + content.replace(/^\[ \]\s+/, "");
          } else if (/^\[x\]\s+/i.test(content)) {
            content = "☑ " + content.replace(/^\[x\]\s+/i, "");
          }
          items.push(`<li>${inlineMd(escapeHtml(content))}</li>`);
          i++;
        }
        out.push(`<ul>${items.join("")}</ul>`);
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        const items = [];
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          const content = lines[i].trim().replace(/^\d+\.\s+/, "");
          items.push(`<li>${inlineMd(escapeHtml(content))}</li>`);
          i++;
        }
        out.push(`<ol>${items.join("")}</ol>`);
        continue;
      }

      // Paragraph
      const pLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,4}\s|[-*]\s|\d+\.\s|>|---|@@CODE_)/.test(lines[i].trim())
      ) {
        pLines.push(inlineMd(escapeHtml(lines[i].trim())));
        i++;
      }
      out.push(`<p>${pLines.join("<br />")}</p>`);
    }

    return out.join("");
  }

  // ---------- Theme & Localization ----------
  function applyTheme() {
    document.documentElement.setAttribute("data-theme", state.theme);
    const isDark = state.theme === "dark";
    $("theme-icon-moon").style.display = isDark ? "none" : "block";
    $("theme-icon-sun").style.display = isDark ? "block" : "none";
  }

  function applyLanguage() {
    const dict = t();
    document.documentElement.setAttribute("lang", dict.code);

    $("brand-tag").textContent = dict.brandTag;
    $("welcome-title").textContent = dict.welcomeTitle;
    $("welcome-tagline").textContent = dict.welcomeTagline;
    $("message-input").placeholder = dict.inputPlaceholder;

    document.querySelectorAll("[data-i18n]").forEach((el) => {
      const key = el.getAttribute("data-i18n");
      if (dict[key]) el.textContent = dict[key];
    });

    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-i18n-placeholder");
      if (dict[key]) el.setAttribute("placeholder", dict[key]);
    });

    document.querySelectorAll(".lang-btn, .lang-chip").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-lang") === state.lang);
    });

    renderModes();
    renderStarters();
    renderProviderPill();
    renderConversations();
  }

  function renderModes() {
    const dict = t();
    const wrap = $("mode-switcher");
    wrap.innerHTML = "";
    dict.modes.forEach((m) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `mode-tab${m.id === state.mode ? " active" : ""}`;
      btn.setAttribute("role", "tab");
      btn.setAttribute("aria-selected", String(m.id === state.mode));
      btn.textContent = m.short;
      btn.title = m.name;
      btn.addEventListener("click", () => {
        state.mode = m.id;
        saveState();
        renderModes();
        renderStarters();
      });
      wrap.appendChild(btn);
    });
  }

  function renderStarters() {
    const dict = t();
    const modeObj = dict.modes.find((m) => m.id === state.mode) || dict.modes[0];
    const grid = $("starter-grid");
    grid.innerHTML = "";
    modeObj.starters.forEach((text) => {
      const card = document.createElement("button");
      card.type = "button";
      card.className = "starter-card";
      card.innerHTML = `<span class="starter-kicker">${escapeHtml(modeObj.kicker)}</span><span class="starter-text">${escapeHtml(text)}</span>`;
      card.addEventListener("click", () => {
        $("message-input").value = text;
        autoResizeInput();
        updateSendButton();
        sendMessage();
      });
      grid.appendChild(card);
    });
  }

  function renderProviderPill() {
    const dot = $("provider-status-dot");
    const label = $("provider-pill-text");
    const s = state.settings;
    if (state.serverConnected) {
      dot.classList.add("live");
      const info = state.serverInfo || {};
      const modelLabel = info.active_provider === "smart" ? "Server Ready" : (info.active_model || "Server Live");
      label.textContent = modelLabel;
      return;
    }
    if (s.provider === "gemini" && s.geminiKey) {
      dot.classList.add("live");
      label.textContent = s.geminiModel || "Gemini";
    } else if (s.provider === "openai" && s.openaiKey) {
      dot.classList.add("live");
      label.textContent = s.openaiModel || "OpenAI";
    } else {
      dot.classList.remove("live");
      label.textContent = t().smartMode;
    }
  }

  // ---------- Conversations ----------
  function getActiveConv() {
    return state.conversations.find((c) => c.id === state.activeConvId) || null;
  }

  function createConversation(initialTitle = "New Chat") {
    const conv = {
      id: uid(),
      title: initialTitle,
      mode: state.mode,
      updatedAt: Date.now(),
      messages: [],
      serverConv: false,
      loaded: true,
    };
    state.conversations.unshift(conv);
    state.activeConvId = conv.id;
    saveState();
    renderConversations();
    return conv;
  }

  function renderConversations() {
    const list = $("conversation-list");
    const query = ($("history-search").value || "").trim().toLowerCase();
    const filtered = state.conversations.filter((c) =>
      c.title.toLowerCase().includes(query)
    );
    list.innerHTML = "";

    if (!filtered.length) {
      list.innerHTML = `<div class="conv-empty">${escapeHtml(t().noChats)}</div>`;
      return;
    }

    filtered.forEach((conv) => {
      const item = document.createElement("div");
      item.className = `conv-item${conv.id === state.activeConvId ? " active" : ""}`;
      item.innerHTML = `
        <span class="conv-title">${escapeHtml(conv.title)}</span>
        <button type="button" class="conv-del-btn" aria-label="Delete conversation" title="Delete">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>
        </button>
      `;
      item.addEventListener("click", async (e) => {
        if (e.target.closest(".conv-del-btn")) {
          e.stopPropagation();
          if (state.serverConnected && conv.serverConv) {
            fetch(`${apiBase()}/api/conversations/${encodeURIComponent(conv.id)}`, { method: "DELETE" }).catch(() => {});
          }
          state.conversations = state.conversations.filter((c) => c.id !== conv.id);
          if (state.activeConvId === conv.id) {
            state.activeConvId = null;
          }
          saveState();
          renderConversations();
          renderMessages();
          return;
        }
        state.activeConvId = conv.id;
        closeMobileSidebar();
        if (state.serverConnected && conv.serverConv && !conv.loaded) {
          try {
            const res = await fetch(`${apiBase()}/api/conversations/${encodeURIComponent(conv.id)}`);
            if (res.ok) {
              const full = await res.json();
              conv.messages = (full.messages || []).map((m) => ({
                role: m.role,
                content: m.content,
                lang: m.lang,
                provider: m.provider,
                ts: m.created_at,
              }));
              conv.loaded = true;
            }
          } catch (_) {}
        }
        renderConversations();
        renderMessages();
      });
      list.appendChild(item);
    });
  }

  function renderMessages() {
    const conv = getActiveConv();
    const welcome = $("welcome-state");
    const list = $("messages-list");
    list.innerHTML = "";

    if (!conv || conv.messages.length === 0) {
      welcome.hidden = false;
      return;
    }

    welcome.hidden = true;
    const dict = t();

    conv.messages.forEach((msg, index) => {
      const row = document.createElement("div");
      row.className = `msg-row ${msg.role}`;

      if (msg.role === "user") {
        row.innerHTML = `<div class="msg-content">${escapeHtml(msg.content)}</div>`;
      } else {
        const langBadge =
          msg.lang === "ta" ? "தமிழ்" : msg.lang === "si" ? "සිංහල" : "EN";
        const providerBadge = msg.provider ? `<span class="msg-badge gold">${escapeHtml(msg.provider)}</span>` : "";

        row.innerHTML = `
          <img src="./assets/chelvasmart-logo.jpg" alt="ChelvaSmart" class="msg-avatar" />
          <div class="msg-content">
            <div class="msg-meta-top">
              <span class="msg-sender">ChelvaSmart</span>
              <span class="msg-badge">${langBadge}</span>
              ${providerBadge}
            </div>
            <div class="markdown-body">${renderMarkdown(msg.content)}</div>
            <div class="msg-actions">
              <button type="button" class="msg-action-btn" data-action="copy">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
                <span>${escapeHtml(dict.copy)}</span>
              </button>
              <button type="button" class="msg-action-btn" data-action="listen">
                <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>
                <span>${escapeHtml(dict.listen)}</span>
              </button>
              ${
                index === conv.messages.length - 1
                  ? `<button type="button" class="msg-action-btn" data-action="regen">
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/></svg>
                      <span>${escapeHtml(dict.regenerate)}</span>
                    </button>`
                  : ""
              }
            </div>
          </div>
        `;

        row.querySelector('[data-action="copy"]').addEventListener("click", () => {
          navigator.clipboard?.writeText(msg.content).then(() => showToast(dict.copied));
        });
        row.querySelector('[data-action="listen"]').addEventListener("click", () => {
          speakText(msg.content, msg.lang || state.lang);
        });
        const regenBtn = row.querySelector('[data-action="regen"]');
        if (regenBtn) {
          regenBtn.addEventListener("click", () => regenerateLast());
        }
      }
      list.appendChild(row);
    });

    scrollToBottom();
  }

  function showTypingIndicator() {
    const list = $("messages-list");
    $("welcome-state").hidden = true;
    const row = document.createElement("div");
    row.className = "msg-row assistant";
    row.id = "typing-row";
    row.innerHTML = `
      <img src="./assets/chelvasmart-logo.jpg" alt="ChelvaSmart" class="msg-avatar" />
      <div class="msg-content">
        <div class="typing-dots"><span></span><span></span><span></span></div>
      </div>
    `;
    list.appendChild(row);
    scrollToBottom();
  }

  function removeTypingIndicator() {
    $("typing-row")?.remove();
  }

  function scrollToBottom() {
    const scroller = $("chat-scroll");
    scroller.scrollTop = scroller.scrollHeight;
  }

  // ---------- Sending Messages ----------
  async function sendMessage(overrideText) {
    if (state.isSending) return;
    const input = $("message-input");
    const text = (overrideText !== undefined ? overrideText : input.value).trim();
    if (!text) return;

    let conv = getActiveConv();
    if (!conv) {
      const title = text.slice(0, 48) + (text.length > 48 ? "…" : "");
      conv = createConversation(title);
    }

    conv.messages.push({ role: "user", content: text, ts: Date.now() });
    conv.updatedAt = Date.now();

    if (overrideText === undefined) {
      input.value = "";
      autoResizeInput();
    }
    state.isSending = true;
    updateSendButton();
    renderMessages();
    showTypingIndicator();

    try {
      if (state.serverConnected) {
        const res = await fetch(`${apiBase()}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            conversation_id: conv.serverConv ? conv.id : null,
            message: text,
            mode: state.mode,
            lang: state.lang,
            use_web_search: state.useWebSearch,
            trilingual_pack: state.trilingualPack,
            doc_ids: state.docs.filter((d) => d.serverDoc).map((d) => d.id),
          }),
        });
        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Server error (${res.status}): ${errText.slice(0, 180)}`);
        }
        const data = await res.json();
        if (!conv.serverConv && data.conversation_id) {
          conv.id = data.conversation_id;
          conv.serverConv = true;
          conv.loaded = true;
          state.activeConvId = conv.id;
        }
        if (data.conversation_title) conv.title = data.conversation_title;
        conv.messages.push({
          role: "assistant",
          content: data.assistant_message?.content || "",
          lang: data.detected_lang || state.lang,
          provider: data.provider || "ChelvaSmart Server",
          ts: Date.now(),
        });
        conv.updatedAt = Date.now();
      } else {
        const history = conv.messages.slice(0, -1);
        const reply = await window.CHELVA_ENGINE.generateReply({
          message: text,
          history,
          modeId: state.mode,
          uiLang: state.lang,
          trilingualPack: state.trilingualPack,
          settings: state.settings,
          docs: state.docs,
        });

        conv.messages.push({
          role: "assistant",
          content: reply.text,
          lang: reply.detectedLang || state.lang,
          provider: reply.provider,
          ts: Date.now(),
        });
        conv.updatedAt = Date.now();
      }
    } catch (err) {
      conv.messages.push({
        role: "assistant",
        content: `**Connection error:** ${err.message || "Could not reach AI provider."}\n\nYou can switch back to **Built-in Smart Mode** in Settings anytime to continue free without an API key.`,
        lang: state.lang,
        provider: "Error",
        ts: Date.now(),
      });
    } finally {
      removeTypingIndicator();
      state.isSending = false;
      saveState();
      renderConversations();
      renderMessages();
      updateSendButton();
    }
  }

  async function regenerateLast() {
    const conv = getActiveConv();
    if (!conv || conv.messages.length < 2 || state.isSending) return;
    if (conv.messages[conv.messages.length - 1].role === "assistant") {
      conv.messages.pop();
    }
    const lastUser = conv.messages.pop();
    if (lastUser && lastUser.role === "user") {
      await sendMessage(lastUser.content);
    }
  }

  // ---------- Composer Helpers ----------
  function autoResizeInput() {
    const el = $("message-input");
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }

  function updateSendButton() {
    const hasText = $("message-input").value.trim().length > 0;
    $("send-btn").disabled = state.isSending || !hasText;
  }

  // ---------- Voice Input & TTS ----------
  let recognition = null;
  let isRecording = false;

  function toggleVoiceInput() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      showToast("Voice input is supported in Chrome, Edge, and Safari.");
      return;
    }
    const btn = $("voice-input-btn");
    if (isRecording && recognition) {
      recognition.stop();
      return;
    }

    recognition = new SR();
    recognition.lang = t().speechLang || "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      isRecording = true;
      btn.classList.add("recording");
    };
    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || "";
      if (transcript) {
        const input = $("message-input");
        input.value = (input.value ? input.value + " " : "") + transcript;
        autoResizeInput();
        updateSendButton();
      }
    };
    recognition.onerror = () => {
      showToast("Could not capture voice — please check microphone permission.");
    };
    recognition.onend = () => {
      isRecording = false;
      btn.classList.remove("recording");
    };
    recognition.start();
  }

  function speakText(text, lang) {
    if (!("speechSynthesis" in window)) {
      showToast("Speech playback is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const plain = text.replace(/[#*`|>[\]()_]/g, " ").replace(/\s+/g, " ").trim().slice(0, 900);
    const utter = new SpeechSynthesisUtterance(plain);
    utter.lang = lang === "ta" ? "ta-IN" : lang === "si" ? "si-LK" : "en-US";
    utter.rate = 1.0;
    window.speechSynthesis.speak(utter);
  }

  // ---------- Documents ----------
  function renderDocs() {
    $("doc-count-badge").textContent = String(state.docs.length);
    const bar = $("attached-docs-bar");
    const list = $("modal-doc-list");

    const removeDoc = (doc) => {
      if (state.serverConnected && doc.serverDoc) {
        fetch(`${apiBase()}/api/documents/${encodeURIComponent(doc.id)}`, { method: "DELETE" }).catch(() => {});
      }
      state.docs = state.docs.filter((d) => d.id !== doc.id);
      saveState();
      renderDocs();
    };

    bar.innerHTML = "";
    bar.hidden = state.docs.length === 0;
    state.docs.forEach((doc) => {
      const chip = document.createElement("span");
      chip.className = "attached-doc-chip";
      chip.innerHTML = `${escapeHtml(doc.name)} <button type="button" aria-label="Remove">×</button>`;
      chip.querySelector("button").addEventListener("click", () => removeDoc(doc));
      bar.appendChild(chip);
    });

    list.innerHTML = "";
    if (!state.docs.length) {
      list.innerHTML = `<div class="conv-empty">No documents attached yet.</div>`;
      return;
    }
    state.docs.forEach((doc) => {
      const row = document.createElement("div");
      const count = doc.charCount || (doc.content || "").length;
      row.className = "doc-row";
      row.innerHTML = `
        <div class="doc-info">
          <div class="doc-name">${escapeHtml(doc.name)}</div>
          <div class="doc-meta">${count.toLocaleString()} characters${doc.serverDoc ? " · Server RAG" : ""}</div>
        </div>
        <button type="button" class="btn-ghost" data-remove="${doc.id}">Remove</button>
      `;
      row.querySelector("[data-remove]").addEventListener("click", () => removeDoc(doc));
      list.appendChild(row);
    });
  }

  function handleFiles(fileList) {
    Array.from(fileList || []).forEach(async (file) => {
      if (state.serverConnected) {
        const fd = new FormData();
        fd.append("file", file);
        try {
          const res = await fetch(`${apiBase()}/api/documents`, { method: "POST", body: fd });
          if (!res.ok) {
            const err = await res.json().catch(() => ({}));
            showToast(err.detail || `Could not upload ${file.name}`);
            return;
          }
          const doc = await res.json();
          state.docs.push({
            id: doc.id,
            name: doc.filename,
            content: doc.summary_preview || "",
            charCount: doc.char_count || 0,
            serverDoc: true,
          });
          saveState();
          renderDocs();
          showToast(`Indexed ${doc.filename} (${doc.chunk_count} chunks)`);
        } catch (_) {
          showToast(`Upload failed for ${file.name}`);
        }
        return;
      }

      if (/\.(pdf|docx)$/i.test(file.name)) {
        showToast("PDF/DOCX indexing requires ChelvaSmart Server — connect one in Settings or upload TXT/MD/CSV.");
        return;
      }
      if (file.size > 300_000) {
        showToast(`${file.name} is too large (max 300 KB in Browser Mode).`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const content = String(reader.result || "").trim();
        if (!content) return;
        state.docs.push({ id: uid(), name: file.name, content, charCount: content.length, serverDoc: false });
        saveState();
        renderDocs();
        showToast(`Attached ${file.name}`);
      };
      reader.readAsText(file);
    });
  }

  // ---------- Budget & ROI Calculator ----------
  function updateCalculator() {
    const budget = Math.max(0, Number($("calc-budget").value) || 0);
    const currency = $("calc-currency").value || "LKR";
    const goal = $("calc-goal").value;
    const cpc = Math.max(0.01, Number($("calc-cpc").value) || 1);
    const aov = Math.max(1, Number($("calc-order-value").value) || 1);

    const meta = Number($("alloc-meta").value) || 0;
    const google = Number($("alloc-google").value) || 0;
    const tiktok = Number($("alloc-tiktok").value) || 0;
    const content = Number($("alloc-content").value) || 0;
    const totalPct = meta + google + tiktok + content;

    const fmt = (val) => window.CHELVA_ENGINE.formatMoney(val, currency);

    $("alloc-meta-pct").textContent = `${meta}%`;
    $("alloc-meta-amt").textContent = fmt((budget * meta) / 100);
    $("alloc-google-pct").textContent = `${google}%`;
    $("alloc-google-amt").textContent = fmt((budget * google) / 100);
    $("alloc-tiktok-pct").textContent = `${tiktok}%`;
    $("alloc-tiktok-amt").textContent = fmt((budget * tiktok) / 100);
    $("alloc-content-pct").textContent = `${content}%`;
    $("alloc-content-amt").textContent = fmt((budget * content) / 100);

    const warn = $("alloc-warning");
    if (totalPct !== 100) {
      warn.hidden = false;
      warn.textContent = `Channel shares currently total ${totalPct}% — adjust sliders so they equal 100%.`;
    } else {
      warn.hidden = true;
    }

    const leadRate = goal === "leads" ? 0.11 : goal === "funding" ? 0.06 : goal === "awareness" ? 0.04 : 0.08;
    const closeRate = goal === "funding" ? 0.28 : goal === "sales" ? 0.25 : 0.18;

    const clicks = Math.round(budget / cpc);
    const leads = Math.round(clicks * leadRate);
    const convs = Math.round(leads * closeRate);
    const revenue = convs * aov;
    const roas = budget > 0 ? revenue / budget : 0;

    $("metric-clicks").textContent = clicks.toLocaleString();
    $("metric-leads").textContent = leads.toLocaleString();
    $("metric-conv").textContent = convs.toLocaleString();
    $("metric-rev").textContent = fmt(revenue);
    $("metric-roas").textContent = `${roas.toFixed(1)}x`;
  }

  function sendCalcPlanToChat() {
    const budget = Number($("calc-budget").value) || 0;
    const currency = $("calc-currency").value;
    const goal = $("calc-goal").value;
    const meta = $("alloc-meta").value;
    const google = $("alloc-google").value;
    const tiktok = $("alloc-tiktok").value;
    const content = $("alloc-content").value;
    const roas = $("metric-roas").textContent;
    const rev = $("metric-rev").textContent;

    const prompt =
      state.lang === "ta"
        ? `எனது ${currency} ${budget.toLocaleString()} மாதாந்திர பட்ஜெட்டை (Meta ${meta}%, Google ${google}%, TikTok ${tiktok}%, Content/Retargeting ${content}%) இலக்கு "${goal}"-க்கு ஏற்ப திட்டமிடுங்கள். எதிர்பார்க்கப்படும் வருவாய்: ${rev}, ROAS: ${roas}.`
        : state.lang === "si"
        ? `මගේ ${currency} ${budget.toLocaleString()} මාසික අයවැය (Meta ${meta}%, Google ${google}%, TikTok ${tiktok}%, Content/Retargeting ${content}%) "${goal}" අරමුණ සඳහා සැලසුම් කරන්න. අපේක්ෂිත ආදායම: ${rev}, ROAS: ${roas}.`
        : `Build a detailed digital marketing and funding growth plan for my ${currency} ${budget.toLocaleString()} monthly budget split across Meta (${meta}%), Google (${google}%), TikTok (${tiktok}%), and Content/Retargeting (${content}%). Objective: ${goal}. Projected revenue: ${rev} (${roas} ROAS).`;

    closeModal("calculator-modal");
    state.mode = "budget";
    renderModes();
    sendMessage(prompt);
  }

  // ---------- Settings Modal ----------
  function populateSettingsForm() {
    const s = state.settings;
    $("setting-server-url").value = s.serverUrl || "";
    $("setting-provider").value = s.provider;
    $("setting-currency").value = s.currency;
    $("setting-gemini-key").value = s.geminiKey;
    $("setting-gemini-model").value = s.geminiModel;
    $("setting-openai-key").value = s.openaiKey;
    $("setting-openai-model").value = s.openaiModel;
    $("setting-openai-base").value = s.openaiBase;
    $("setting-business-profile").value = s.businessProfile;
    toggleProviderSections();
    $("connection-test-result").hidden = true;
  }

  function toggleProviderSections() {
    const p = $("setting-provider").value;
    $("section-gemini").hidden = p !== "gemini";
    $("section-openai").hidden = p !== "openai";
  }

  function readSettingsForm() {
    return {
      serverUrl: $("setting-server-url").value.trim().replace(/\/+$/, ""),
      provider: $("setting-provider").value,
      currency: $("setting-currency").value,
      geminiKey: $("setting-gemini-key").value.trim(),
      geminiModel: $("setting-gemini-model").value.trim() || "gemini-2.5-flash",
      openaiKey: $("setting-openai-key").value.trim(),
      openaiModel: $("setting-openai-model").value.trim() || "gpt-4o-mini",
      openaiBase: $("setting-openai-base").value.trim() || "https://api.openai.com/v1",
      businessProfile: $("setting-business-profile").value.trim(),
    };
  }

  // ---------- Modals & Sidebar ----------
  function openModal(id) {
    $(id).hidden = false;
  }
  function closeModal(id) {
    $(id).hidden = true;
  }
  function openMobileSidebar() {
    $("sidebar").classList.add("open");
    $("sidebar-backdrop").classList.add("open");
  }
  function closeMobileSidebar() {
    $("sidebar").classList.remove("open");
    $("sidebar-backdrop").classList.remove("open");
  }

  function exportChatMarkdown() {
    const conv = getActiveConv();
    if (!conv || !conv.messages.length) {
      showToast("Start a conversation before exporting.");
      return;
    }
    const md = [
      `# ${conv.title}`,
      `*Exported from ChelvaSmart*`,
      "",
      ...conv.messages.map((m) => `### ${m.role === "user" ? "You" : "ChelvaSmart"}\n\n${m.content}\n`),
    ].join("\n");
    const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `chelvasmart-${conv.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Exported conversation as Markdown.");
  }

  // ---------- Event Binding ----------
  function bindEvents() {
    document.querySelectorAll(".lang-btn, .lang-chip").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lang = btn.getAttribute("data-lang");
        saveState();
        applyLanguage();
      });
    });

    $("new-chat-btn").addEventListener("click", () => {
      state.activeConvId = null;
      closeMobileSidebar();
      renderConversations();
      renderMessages();
      $("message-input").focus();
    });

    $("history-search").addEventListener("input", renderConversations);
    $("theme-toggle-btn").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      saveState();
      applyTheme();
    });

    $("export-chat-btn").addEventListener("click", exportChatMarkdown);
    $("open-sidebar-btn").addEventListener("click", openMobileSidebar);
    $("close-sidebar-btn").addEventListener("click", closeMobileSidebar);
    $("sidebar-backdrop").addEventListener("click", closeMobileSidebar);

    $("open-calculator-btn").addEventListener("click", () => {
      $("calc-currency").value = state.settings.currency || "LKR";
      updateCalculator();
      openModal("calculator-modal");
    });
    $("quick-calc-btn").addEventListener("click", () => {
      $("calc-currency").value = state.settings.currency || "LKR";
      updateCalculator();
      openModal("calculator-modal");
    });
    $("open-docs-btn").addEventListener("click", () => openModal("docs-modal"));
    $("open-settings-btn").addEventListener("click", () => {
      populateSettingsForm();
      openModal("settings-modal");
    });
    $("provider-pill").addEventListener("click", () => {
      populateSettingsForm();
      openModal("settings-modal");
    });

    document.querySelectorAll("[data-close-modal]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close-modal")));
    });

    document.querySelectorAll(".modal-overlay").forEach((overlay) => {
      overlay.addEventListener("click", (e) => {
        if (e.target === overlay) overlay.hidden = true;
      });
    });

    // Composer
    const input = $("message-input");
    input.addEventListener("input", () => {
      autoResizeInput();
      updateSendButton();
    });
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        sendMessage();
      }
    });
    $("composer-form").addEventListener("submit", (e) => {
      e.preventDefault();
      sendMessage();
    });

    $("web-search-toggle")?.addEventListener("click", (e) => {
      state.useWebSearch = !state.useWebSearch;
      e.currentTarget.setAttribute("aria-pressed", String(state.useWebSearch));
      showToast(state.useWebSearch ? "Live web search enabled" : "Live web search off");
    });

    $("trilingual-toggle").addEventListener("click", (e) => {
      state.trilingualPack = !state.trilingualPack;
      e.currentTarget.setAttribute("aria-pressed", String(state.trilingualPack));
      showToast(
        state.trilingualPack
          ? "3-Language Pack enabled (EN + தமிழ் + සිංහල)"
          : "3-Language Pack turned off"
      );
    });

    $("voice-input-btn").addEventListener("click", toggleVoiceInput);

    // File uploads
    $("attach-file-btn").addEventListener("click", () => $("quick-file-input").click());
    $("quick-file-input").addEventListener("change", (e) => {
      handleFiles(e.target.files);
      e.target.value = "";
    });
    $("docs-dropzone").addEventListener("click", () => $("modal-file-input").click());
    $("modal-file-input").addEventListener("change", (e) => {
      handleFiles(e.target.files);
      e.target.value = "";
    });
    $("docs-dropzone").addEventListener("dragover", (e) => {
      e.preventDefault();
      $("docs-dropzone").classList.add("dragover");
    });
    $("docs-dropzone").addEventListener("dragleave", () => {
      $("docs-dropzone").classList.remove("dragover");
    });
    $("docs-dropzone").addEventListener("drop", (e) => {
      e.preventDefault();
      $("docs-dropzone").classList.remove("dragover");
      handleFiles(e.dataTransfer.files);
    });

    // Calculator inputs
    ["calc-budget", "calc-currency", "calc-goal", "calc-cpc", "calc-order-value", "alloc-meta", "alloc-google", "alloc-tiktok", "alloc-content"].forEach((id) => {
      $(id).addEventListener("input", updateCalculator);
      $(id).addEventListener("change", updateCalculator);
    });
    $("calc-ask-btn").addEventListener("click", sendCalcPlanToChat);

    // Settings
    $("setting-provider").addEventListener("change", toggleProviderSections);
    $("settings-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const next = readSettingsForm();
      state.settings = next;
      saveState();
      const connected = await probeServer(next.serverUrl);
      if (connected) {
        try {
          const payload = {
            provider: next.provider,
            currency: next.currency,
            default_lang: state.lang,
            gemini_model: next.geminiModel,
            openai_model: next.openaiModel,
            openai_base_url: next.openaiBase,
            business_profile: next.businessProfile,
          };
          if (next.geminiKey) payload.gemini_api_key = next.geminiKey;
          if (next.openaiKey) payload.openai_api_key = next.openaiKey;
          await fetch(`${apiBase()}/api/settings`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });
          await probeServer(next.serverUrl);
        } catch (_) {}
      }
      renderProviderPill();
      closeModal("settings-modal");
      showToast(connected ? "Connected to ChelvaSmart Server & settings saved." : "Settings saved locally in your browser.");
    });
    $("test-connection-btn").addEventListener("click", async () => {
      const box = $("connection-test-result");
      box.hidden = false;
      box.className = "connection-result";
      box.textContent = "Testing connection...";
      const formSettings = readSettingsForm();
      if (formSettings.serverUrl || state.serverConnected) {
        try {
          const url = (formSettings.serverUrl || apiBase()).replace(/\/+$/, "");
          const resp = await fetch(`${url}/api/health`);
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const data = await resp.json();
          box.className = "connection-result ok";
          box.textContent = `Server connected (${data.active_model || data.active_provider}).`;
          return;
        } catch (err) {
          box.className = "connection-result err";
          box.textContent = `Server unreachable: ${err.message}`;
          return;
        }
      }
      try {
        const res = await window.CHELVA_ENGINE.testConnection(formSettings);
        box.className = "connection-result ok";
        box.textContent = res.message;
      } catch (err) {
        box.className = "connection-result err";
        box.textContent = err.message || "Connection failed.";
      }
    });
  }

  // ---------- Init ----------
  loadState();
  applyTheme();
  applyLanguage();
  renderDocs();
  renderMessages();
  updateCalculator();
  bindEvents();
  probeServer();
})();
