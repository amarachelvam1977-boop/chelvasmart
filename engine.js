/**
 * ChelvaSmart AI Engine
 * - Automatic script/language detection (Tamil, Sinhala, English)
 * - Safe ROAS, CPA, budget-split & arithmetic calculator
 * - Rich local trilingual Funding & Digital Marketing playbook engine (zero API key required)
 * - Optional direct browser REST clients for Google Gemini & OpenAI-compatible APIs
 */
(function () {
  const CURRENCY_SYMBOLS = {
    LKR: "Rs. ",
    USD: "$",
    INR: "₹",
    GBP: "£",
  };

  function formatMoney(amount, currency = "LKR") {
    const sym = CURRENCY_SYMBOLS[currency] || `${currency} `;
    return `${sym}${Math.round(amount).toLocaleString("en-US")}`;
  }

  function detectLanguage(text, fallback = "en") {
    if (!text) return fallback;
    const tamilCount = (text.match(/[\u0B80-\u0BFF]/g) || []).length;
    const sinhalaCount = (text.match(/[\u0D80-\u0DFF]/g) || []).length;
    if (tamilCount >= 2 && tamilCount >= sinhalaCount) return "ta";
    if (sinhalaCount >= 2 && sinhalaCount > tamilCount) return "si";

    // Also catch explicit language requests written in English
    const lower = text.toLowerCase();
    if (/\b(in tamil|tamil language|தமிழில்|tanglish)\b/.test(lower)) return "ta";
    if (/\b(in sinhala|sinhala language|sinha\b|සිංහලෙන්|singlish)\b/.test(lower)) return "si";
    return fallback || "en";
  }

  function extractNumbers(text) {
    const cleaned = text.replace(/,/g, "");
    const matches = cleaned.match(/\d+(?:\.\d+)?/g) || [];
    return matches.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  }

  function detectCurrency(text, defaultCurrency = "LKR") {
    if (/\$|\busd\b/i.test(text)) return "USD";
    if (/₹|\binr\b/i.test(text)) return "INR";
    if (/£|\bgbp\b/i.test(text)) return "GBP";
    if (/\blkr\b|rs\.?/i.test(text)) return "LKR";
    return defaultCurrency;
  }

  function safeEvaluateExpression(text) {
    const exprMatch = text.match(/^[=\s]*([0-9+\-*/().%\s]+)$/);
    if (!exprMatch) return null;
    const expr = exprMatch[1].trim();
    if (!/[+\-*/%]/.test(expr) || expr.length > 80) return null;
    try {
      // Safe strict arithmetic validation before evaluation
      if (!/^[0-9+\-*/().%\s]+$/.test(expr)) return null;
      const result = Function(`"use strict"; return (${expr});`)();
      if (typeof result === "number" && Number.isFinite(result)) {
        return { expr, result };
      }
    } catch (_) {
      return null;
    }
    return null;
  }

  function buildSystemPrompt(modeId, lang, trilingualPack, settings, docs) {
    const langName = { en: "English", ta: "Tamil (தமிழ்)", si: "Sinhala (සිංහල)" }[lang] || "English";
    const modeFocus = {
      funding: "Funding readiness, SME grants, bank/investor preparation, crowdfunding campaigns, NGO/donor funding, and budget justification.",
      ads: "Paid digital marketing campaigns on Meta (Facebook/Instagram), TikTok, Google Search, YouTube, and WhatsApp Business with high-converting hooks and CTAs.",
      budget: "Marketing budget allocation, ROAS/CPA/CTR/CPC math, break-even modeling, unit economics, and maximizing ROI on lean budgets.",
      content: "Content calendars, Reels/TikTok scripts, WhatsApp broadcast sequences, SEO keywords, hashtags, and trust-building organic funnels.",
      pitch: "Grant proposals, investor pitch decks, sponsor outreach emails, executive summaries, and crowdfunding stories.",
    }[modeId] || "Funding and digital marketing strategy.";

    let prompt =
      `You are ChelvaSmart, a practical, senior AI strategist specializing in Funding & Digital Marketing (especially suited for Sri Lanka, South Asia, and global Tamil, Sinhala, and English audiences).\n` +
      `Current mode focus: ${modeFocus}\n` +
      `Primary response language: ${langName}.\n` +
      `Default currency: ${settings.currency || "LKR"}.\n` +
      `Always respond in clear, well-structured Markdown with actionable tables, bullet checklists, realistic benchmarks, and next steps. Never invent fake grant URLs or guaranteed funding promises.\n`;

    if (trilingualPack) {
      prompt += `IMPORTANT: Provide the key campaign copy / headline / CTA / summary in ALL THREE languages: English, Tamil (தமிழ்), and Sinhala (සිංහල).\n`;
    }

    if (settings.businessProfile && settings.businessProfile.trim()) {
      prompt += `\nUser Business / Project Profile:\n${settings.businessProfile.trim()}\n`;
    }

    if (docs && docs.length > 0) {
      prompt += `\nAttached Reference Documents:\n`;
      docs.forEach((doc) => {
        prompt += `--- ${doc.name} ---\n${doc.content.slice(0, 3500)}\n`;
      });
    }

    return prompt;
  }

  function buildTrilingualSampleBlock() {
    return (
      `\n\n---\n### Trilingual Ad & WhatsApp Copy Pack (3-Lang Pack)\n\n` +
      `**English**\n> Turn your idea into steady sales! Get smart quality, fast island-wide delivery & trusted support. Message us on WhatsApp today to claim your launch offer.\n\n` +
      `**தமிழ் (Tamil)**\n> உங்கள் கனவுத் தயாரிப்பை நம்பிக்கையுடன் தொடங்குங்கள்! சிறந்த தரம், விரைவான டெலிவரி மற்றும் சலுகை விலைகள். இன்றே WhatsApp மூலம் எங்களைத் தொடர்பு கொள்ளுங்கள்!\n\n` +
      `**සිංහල (Sinhala)**\n> ඔබේ ව්‍යාපාරය විශ්වාසයෙන් ඉදිරියට ගෙන යන්න! උසස් ප්‍රමිතිය, ඉක්මන් බෙදාහැරීම සහ විශේෂ දීමනා. අදම WhatsApp හරහා අපව සම්බන්ධ කරගන්න!`
    );
  }

  function generateLocalResponse({ message, modeId, lang, trilingualPack, settings, docs }) {
    const currency = detectCurrency(message, settings.currency || "LKR");
    const lower = message.toLowerCase();
    const nums = extractNumbers(message);
    let docNote = "";
    if (docs && docs.length > 0) {
      const names = docs.map((d) => `\`${d.name}\``).join(", ");
      docNote =
        lang === "ta"
          ? `\n\n> **இணைக்கப்பட்ட ஆவணங்கள்:** ${names} குறிப்புகள் கருத்தில் கொள்ளப்பட்டுள்ளன.`
          : lang === "si"
          ? `\n\n> **අමුණා ඇති ලේඛන:** ${names} සටහන් සැලකිල්ලට ගෙන ඇත.`
          : `\n\n> **Context note:** Referencing ${names} (${docs.reduce((s, d) => s + d.content.length, 0).toLocaleString()} chars). Connect Gemini or OpenAI in Settings for deep document Q&A.`;
    }

    // 1. Direct arithmetic expression
    const math = safeEvaluateExpression(message);
    if (math) {
      return {
        text:
          lang === "ta"
            ? `### கணக்கீட்டு முடிவு\n- **சமன்பாடு:** \`${math.expr}\`\n- **விடை:** **${math.result.toLocaleString("en-US", { maximumFractionDigits: 4 })}**\n\nபட்ஜெட் அல்லது ROAS-ஐக் கணக்கிட **ROI Calc** பொத்தானைப் பயன்படுத்தலாம்.`
            : lang === "si"
            ? `### ගණනය කිරීමේ ප්‍රතිඵලය\n- **ගණනය:** \`${math.expr}\`\n- **පිළිතුර:** **${math.result.toLocaleString("en-US", { maximumFractionDigits: 4 })}**\n\nඅයවැය සහ ROAS ගණනය සඳහා **ROI Calc** බොත්තම භාවිතා කරන්න.`
            : `### Calculation Result\n- **Expression:** \`${math.expr}\`\n- **Result:** **${math.result.toLocaleString("en-US", { maximumFractionDigits: 4 })}**\n\nTip: Use the **ROI Calc** button for full channel allocation and ROAS modeling.`,
        detectedLang: lang,
        provider: "ChelvaSmart Local",
      };
    }

    // 2. ROAS / Spend vs Revenue detection
    if (/(roas|roi|return|spend|revenue|profit|லாபம்|வருவாய்|ආදායම|ලාභය)/i.test(lower) && nums.length >= 2) {
      const spend = Math.min(nums[0], nums[1]);
      const revenue = Math.max(nums[0], nums[1]);
      const roas = revenue / spend;
      const net = revenue - spend;
      const margin = ((net / revenue) * 100).toFixed(1);
      const verdictEn = roas >= 3 ? "Strong scaling potential" : roas >= 2 ? "Healthy — optimize creatives to push past 3.0x" : "Below safe margin — review offer & targeting";
      const verdictTa = roas >= 3 ? "சிறந்த வளர்ச்சி வாய்ப்பு (Scale செய்யலாம்)" : roas >= 2 ? "நல்ல நிலை — 3.0x அடைய விளம்பரங்களை மேம்படுத்தவும்" : "கவனம் தேவை — இலக்கு (Targeting) & சலுகையை மாற்றவும்";
      const verdictSi = roas >= 3 ? "විශිෂ්ට වර්ධන හැකියාවක් (Scale කළ හැක)" : roas >= 2 ? "හොඳ මට්ටමක් — 3.0x කරා යාමට දැන්වීම් වැඩිදියුණු කරන්න" : "අවධානය අවශ්‍යයි — targeting සහ offer නැවත පරීක්ෂා කරන්න";

      let text = "";
      if (lang === "ta") {
        text = `### ROAS & லாபப் பகுப்பாய்வு\n\n| அளவுகோல் | மதிப்பு |\n|---|---|\n| விளம்பரச் செலவு | ${formatMoney(spend, currency)} |\n| மொத்த வருவாய் | ${formatMoney(revenue, currency)} |\n| நிகர வேறுபாடு (Gross Return) | **${formatMoney(net, currency)}** |\n| ROAS | **${roas.toFixed(2)}x** |\n| வருவாய் விகிதம் | ${margin}% |\n\n**மதிப்பீடு:** ${verdictTa}\n\n### அடுத்த கட்ட நடவடிக்கைகள்\n1. சிறந்த CTR (>1.5%) தரும் விளம்பரத்தில் 60% பட்ஜெட்டை ஒதுக்கவும்.\n2. WhatsApp / Inbox பின்தொடர்தல் மூலம் conversion விகிதத்தை உயர்த்தவும்.\n3. Retargeting விளம்பரங்களுக்கு 15% பட்ஜெட் ஒதுக்கவும்.`;
      } else if (lang === "si") {
        text = `### ROAS සහ ලාභ විශ්ලේෂණය\n\n| මිනුම | අගය |\n|---|---|\n| දැන්වීම් වියදම | ${formatMoney(spend, currency)} |\n| මුළු ආදායම | ${formatMoney(revenue, currency)} |\n| ශුද්ධ වෙනස (Gross Return) | **${formatMoney(net, currency)}** |\n| ROAS | **${roas.toFixed(2)}x** |\n| ලාභ ප්‍රතිශතය | ${margin}% |\n\n**තක්සේරුව:** ${verdictSi}\n\n### ඊළඟ පියවර\n1. ඉහළම CTR (>1.5%) ලබාදෙන දැන්වීමට අයවැයෙන් 60%ක් වෙන් කරන්න.\n2. WhatsApp / Inbox ප්‍රතිචාර කාලය මිනිත්තු 5කට අඩු කරන්න.\n3. Retargeting දැන්වීම් සඳහා 15%ක් වෙන් කරන්න.`;
      } else {
        text = `### ROAS & Profit Snapshot\n\n| Metric | Value |\n|---|---|\n| Ad Spend | ${formatMoney(spend, currency)} |\n| Revenue Generated | ${formatMoney(revenue, currency)} |\n| Gross Return (Rev − Spend) | **${formatMoney(net, currency)}** |\n| ROAS | **${roas.toFixed(2)}x** |\n| Gross Return Share | ${margin}% |\n\n**Assessment:** ${verdictEn}\n\n### Recommended Next Moves\n1. Shift **60%** of spend toward your top-performing creative (aim for CTR > 1.5%).\n2. Cut cost-per-lead by routing high-intent clicks directly to **WhatsApp Business** with quick-reply pricing.\n3. Keep **15%** reserved for warm retargeting (video viewers & page engagers from the past 30 days).`;
      }
      return { text: text + (trilingualPack ? buildTrilingualSampleBlock() : "") + docNote, detectedLang: lang, provider: "ChelvaSmart Local" };
    }

    // 3. Budget split detection
    if (modeId === "budget" || /(budget|split|allocat|பட்ஜெட்|பிரி|අයවැය|බෙද)/i.test(lower)) {
      const total = nums.find((n) => n >= 1000) || (currency === "USD" ? 1000 : 150000);
      const meta = total * 0.4;
      const google = total * 0.25;
      const tiktok = total * 0.2;
      const retarget = total * 0.15;
      const estCpc = currency === "USD" ? 0.35 : currency === "GBP" ? 0.45 : currency === "INR" ? 12 : 45;
      const clicks = Math.round(total / estCpc);
      const leads = Math.round(clicks * 0.08);

      let text = "";
      if (lang === "ta") {
        text = `### பரிந்துரைக்கப்பட்ட டிஜிட்டல் மார்க்கெட்டிங் பட்ஜெட் (${formatMoney(total, currency)})\n\n| சேனல் | பங்கு | தொகை | முக்கிய நோக்கம் |\n|---|---|---|---|\n| **Meta (Facebook / Instagram)** | 40% | ${formatMoney(meta, currency)} | லீட்கள், WhatsApp செய்திகள் & விற்பனை |\n| **Google Search & YouTube** | 25% | ${formatMoney(google, currency)} | உடனடியாகத் தேடும் வாடிக்கையாளர்கள் |\n| **TikTok & Reels** | 20% | ${formatMoney(tiktok, currency)} | அதிக ரீச் & பிராண்ட் அறிமுகம் |\n| **Content & Retargeting** | 15% | ${formatMoney(retarget, currency)} | பார்த்தவர்களை வாடிக்கையாளராக மாற்றுதல் |\n\n### மதிப்பிடப்பட்ட முடிவுகள் (மாதாந்திரம்)\n- **எதிர்பார்க்கப்படும் கிளிக்குகள்:** ~${clicks.toLocaleString()} (CPC ≈ ${formatMoney(estCpc, currency)})\n- **சாத்தியமான லீட்கள் (8%):** ~${leads.toLocaleString()}\n\n### செலவு கட்டுப்பாட்டு குறிப்புகள்\n1. முதல் 7 நாட்களில் **3 வெவ்வேறு விளம்பர கிரியேட்டிவ்களை** சோதிக்கவும் (தமிழ், சிங்களம், ஆங்கிலம்).\n2. **Budget Planner** கருவியைத் திறந்து உங்கள் விற்பனை விலைக்கு ஏற்ப ROAS-ஐ நேரடியாக மாற்றலாம்.`;
      } else if (lang === "si") {
        text = `### යෝජිත ඩිජිටල් අලෙවිකරණ අයවැය (${formatMoney(total, currency)})\n\n| නාලිකාව | ප්‍රතිශතය | මුදල | ප්‍රධාන අරමුණ |\n|---|---|---|---|\n| **Meta (Facebook / Instagram)** | 40% | ${formatMoney(meta, currency)} | ලීඩ්ස්, WhatsApp පණිවිඩ සහ විකුණුම් |\n| **Google Search & YouTube** | 25% | ${formatMoney(google, currency)} | සක්‍රීයව සොයන පාරිභෝගිකයන් |\n| **TikTok & Reels** | 20% | ${formatMoney(tiktok, currency)} | වැඩි reach සහ brand awareness |\n| **Content & Retargeting** | 15% | ${formatMoney(retarget, currency)} | ආපසු ගෙන්වා විකුණුම් බවට පත් කිරීම |\n\n### ඇස්තමේන්තු මාසික ප්‍රතිඵල\n- **අපේක්ෂිත ක්ලික්:** ~${clicks.toLocaleString()} (CPC ≈ ${formatMoney(estCpc, currency)})\n- **හැකි ලීඩ්ස් (8%):** ~${leads.toLocaleString()}\n\n### ප්‍රායෝගික උපදෙස්\n1. මුල් දින 7 තුළ **වෙනස් දැන්වීම් 3ක්** පරීක්ෂා කරන්න (සිංහල, දෙමළ, ඉංග්‍රීසි).\n2. ඔබේ නිෂ්පාදන මිල අනුව ROAS බැලීමට **Budget Planner** මෙවලම භාවිතා කරන්න.`;
      } else {
        text = `### Recommended Channel Allocation (${formatMoney(total, currency)})\n\n| Channel | Share | Allocation | Primary Role |\n|---|---|---|---|\n| **Meta (Facebook / Instagram)** | 40% | ${formatMoney(meta, currency)} | WhatsApp inquiries, leads & direct sales |\n| **Google Search & YouTube** | 25% | ${formatMoney(google, currency)} | High-intent buyers actively searching |\n| **TikTok & Short Video** | 20% | ${formatMoney(tiktok, currency)} | Low-CPM discovery & local viral reach |\n| **Content, WhatsApp & Retargeting** | 15% | ${formatMoney(retarget, currency)} | Closing warm viewers & repeat buyers |\n\n### Baseline Monthly Projections\n- **Est. Clicks:** ~${clicks.toLocaleString()} (at ~${formatMoney(estCpc, currency)} CPC)\n- **Est. Leads (8% rate):** ~${leads.toLocaleString()}\n\n### Execution Rules\n1. Test **3 creatives** in Week 1 (native Tamil, Sinhala, and English hooks outperform translated text).\n2. Pause any ad with CTR below **1.0%** after 2,000 impressions and reallocate to your winner.\n3. Open **Budget Planner** in the sidebar to customize sliders and export your exact numbers.`;
      }
      return { text: text + (trilingualPack ? buildTrilingualSampleBlock() : "") + docNote, detectedLang: lang, provider: "ChelvaSmart Local" };
    }

    // 4. Funding & Grants mode
    if (modeId === "funding" || /(fund|grant|loan|crowdfund|investor|capital|நிதி|மானியம்|கடன்|අරමුදල්|ප්‍රදාන|ණය)/i.test(lower)) {
      const target = nums.find((n) => n >= 10000) || (currency === "USD" ? 5000 : 500000);
      let text = "";
      if (lang === "ta") {
        text = `### நிதி திரட்டல் & மானியத் தயார்நிலைத் திட்டம் (${formatMoney(target, currency)})\n\n#### 1. ஆராய வேண்டிய 4 நிதி ஆதாரங்கள்\n- **வங்கி & SME திட்டங்கள்:** சிறு மற்றும் நடுத்தர தொழில் முனைவோருக்கான சலுகைக் கடன்கள் மற்றும் தொழில்நுட்ப மேம்பாட்டு மானியங்கள்.\n- **அரசு / NGO / ஏற்றுமதி மானியங்கள்:** பெண்கள், இளைஞர்கள், விவசாயம் மற்றும் டிஜிட்டல் ஏற்றுமதி சார்ந்த திட்டங்கள்.\n- **Crowdfunding & சமூக ஆதரவு:** Diaspora மற்றும் உள்ளூர் ஆதரவாளர்களுக்கான 30-நாள் பிரச்சாரம்.\n- **முன்கூட்டிய விற்பனை (Pre-orders):** விளம்பர பட்ஜெட் உருவாக்க ஆரம்ப தள்ளுபடி முன்பதிவுகள்.\n\n#### 2. விண்ணப்பத்திற்குத் தயாரிக்க வேண்டிய ஆவணங்கள்\n- [ ] வணிகப் பதிவு (BR) மற்றும் வங்கி அறிக்கை (6–12 மாதங்கள்)\n- [ ] 1-பக்க சுருக்கம் (பிரச்சனை → தீர்வு → சந்தை → தேவைப்படும் நிதி)\n- [ ] **நிதிப் பயன்பாட்டு அட்டவணை:** 40% தயாரிப்பு/சரக்கு · 35% டிஜிட்டல் மார்க்கெட்டிங் · 25% செயல்பாட்டு இருப்பு\n- [ ] 6 மாத வருவாய் கணிப்பு & ROAS இலக்குகள்\n\n#### 3. 30-நாள் நிதி பிரச்சார வடிவம்\n1. **நாள் 1–7:** உங்கள் கதை + 30 வினாடி அறிமுக வீடியோ + WhatsApp ஆதரவாளர் குழு.\n2. **நாள் 8–20:** தினசரி முன்னேற்ற அப்டேட்கள் + சான்றுகள் (testimonials) + இலக்கு அளவுகோல்.\n3. **நாள் 21–30:** "கடைசி 7 நாட்கள்" அவசர அழைப்பு மற்றும் நன்றிச் செய்திகள்.`;
      } else if (lang === "si") {
        text = `### අරමුදල් සොයාගැනීමේ සහ ප්‍රදාන සූදානම් සැලැස්ම (${formatMoney(target, currency)})\n\n#### 1. සලකා බැලිය යුතු ප්‍රධාන මූලාශ්‍ර 4ක්\n- **SME බැංකු සහන ණය:** කුඩා හා මධ්‍ය පරිමාණ ව්‍යාපාර සඳහා සහන පොලී ක්‍රම සහ ප්‍රාග්ධන ආධාර.\n- **රාජ්‍ය / NGO / අපනයන ප්‍රදාන:** තරුණ, කාන්තා, කෘෂි සහ ඩිජිටල් අපනයන ව්‍යාපෘති සඳහා අරමුදල්.\n- **Crowdfunding ව්‍යාපාර:** දේශීය හා විදේශීය ආධාරකරුවන්ගෙන් දින 30කින් අරමුදල් රැස්කිරීම.\n- **පූර්ව ඇණවුම් (Pre-orders):** දැන්වීම් අයවැය සකසා ගැනීමට මුල් වට්ටම් සමඟ පූර්ව විකුණුම්.\n\n#### 2. අත්‍යවශ්‍ය ලේඛන පිරික්සුම් ලැයිස්තුව\n- [ ] ව්‍යාපාර ලියාපදිංචිය (BR) සහ බැංකු ප්‍රකාශන (මාස 6–12)\n- [ ] පිටු 1ක සාරාංශය (ගැටලුව → විසඳුම → වෙළඳපොළ → අවශ්‍ය අරමුදල)\n- [ ] **අරමුදල් බෙදීම:** 40% නිෂ්පාදන · 35% ඩිජිටල් අලෙවිකරණය · 25% මෙහෙයුම් සංචිතය\n- [ ] මාස 6ක ආදායම් පුරෝකථනය සහ ROAS ඉලක්ක\n\n#### 3. දින 30ක crowdfunding ක්‍රමවේදය\n1. **දින 1–7:** ඔබේ කතාව + තත්පර 30ක වීඩියෝව + WhatsApp ප්‍රජා කණ්ඩායම.\n2. **දින 8–20:** දෛනික ප්‍රගති යාවත්කාලීන + පාරිභෝගික සාක්ෂි.\n3. **දින 21–30:** "අවසන් දින 7" දැන්වීම් සහ ආධාරකරුවන්ට ස්තුති පණිවිඩ.`;
      } else {
        text = `### Funding Readiness & Digital Growth Roadmap (${formatMoney(target, currency)})\n\n#### 1. Four Funding Tracks to Pursue\n- **SME Banks & Concessional Loans:** Working capital and digital-upgrade credit lines with clear repayment plans.\n- **Grants & Development Programs:** Non-dilutive grants for youth, women-led, eco, agriculture, or export-ready digital ventures.\n- **Crowdfunding & Community Backing:** 30-day milestone campaigns tailored to local & diaspora supporters.\n- **Pre-Order Revenue Financing:** Fund your first ad cycle directly from early-bird customer pre-orders.\n\n#### 2. Funding Application Checklist\n- [ ] Business registration (BR) & 6–12 months of bank statements / sales ledger\n- [ ] 1-page Executive Summary (Problem → Solution → Traction → Ask)\n- [ ] **Clear Use of Funds:** 40% Product/Stock · 35% Digital Marketing & Customer Acquisition · 25% Reserve/Operations\n- [ ] 6-month revenue forecast backed by CPA & ROAS assumptions (use **Budget Planner**)\n\n#### 3. 30-Day Launch & Fundraising Sprint\n1. **Days 1–7 (Warm-Up):** Founder video (30s) + landing page / WhatsApp broadcast list + early backers.\n2. **Days 8–20 (Proof):** Daily traction milestones, short testimonial clips, and micro-ad boosts.\n3. **Days 21–30 (Close):** Urgency countdown, sponsor outreach, and clear impact thank-you updates.\n\n> Want a **Grant Proposal** or **Investor Pitch Deck**? Switch to the **Proposals** tab and tell me your business name, sector, and target amount.`;
      }
      return { text: text + (trilingualPack ? buildTrilingualSampleBlock() : "") + docNote, detectedLang: lang, provider: "ChelvaSmart Local" };
    }

    // 5. Ad Campaigns mode
    if (modeId === "ads" || /(ad\b|ads\b|facebook|meta|instagram|tiktok|whatsapp|விளம்பரம்|දැන්වීම්)/i.test(lower)) {
      let text = "";
      if (lang === "ta") {
        text = `### உயர் மாற்றம் தரும் விளம்பர தொகுப்பு (Meta, Instagram & TikTok)\n\n#### விளம்பரம் 1 — சிக்கல் & தீர்வு (Problem–Solution Hook)\n- **தலைப்பு (Headline):** நேரம் & பணம் மிச்சம்! உங்கள் தேவைக்கு சிறந்த தேர்வு\n- **முதன்மை உரை:** தினசரி தரமான சேவையைத் தேடுகிறீர்களா? நம்பகமான தரம், விரைவான டெலிவரி மற்றும் சிறந்த விலையில் இப்போது கிடைக்கிறது. ஆர்டர் செய்ய கீழே உள்ள **WhatsApp** பொத்தானை அழுத்தவும்.\n- **CTA:** *WhatsApp-இல் செய்தி அனுப்பவும்*\n\n#### விளம்பரம் 2 — சமூக நம்பிக்கை (Social Proof)\n- **தலைப்பு:** 500+ மகிழ்ச்சியான வாடிக்கையாளர்கள் தேர்வு செய்தது\n- **முதன்மை உரை:** "சிறந்த தரம், சொன்ன நேரத்தில் டெலிவரி!" — நீங்களும் இன்றே முயற்சி செய்து முதல் ஆர்டருக்கு சிறப்பு சலுகை பெறுங்கள்.\n- **CTA:** *இப்போது ஆர்டர் செய்க*\n\n#### விளம்பரம் 3 — 15 வினாடி TikTok / Reels ஸ்கிரிப்ட்\n1. **0–3s:** "இன்னும் இதற்காக அதிக செலவு செய்கிறீர்களா?" (நேரடி காட்சி)\n2. **3–10s:** தயாரிப்பின் நன்மையை 3 விரைவான காட்சிகளில் காட்டவும்.\n3. **10–15s:** "கீழே உள்ள இணைப்பு / WhatsApp-இல் 'INFO' என அனுப்புங்கள்!"\n\n**இலக்கு (Targeting):** கொழும்பு, யாழ்ப்பாணம், கண்டி, மட்டக்களப்பு · வயது 21–48 · ஆர்வங்கள்: Online Shopping, Small Business, Entrepreneurship.`;
      } else if (lang === "si") {
        text = `### ඉහළ ප්‍රතිඵල ගෙනෙන දැන්වීම් කට්ටලය (Meta, Instagram & TikTok)\n\n#### දැන්වීම 1 — ගැටලුව සහ විසඳුම\n- **ශීර්ෂය (Headline):** කාලයත් මුදලත් ඉතිරි කරගන්න — විශ්වාසනීය තේරීම!\n- **ප්‍රධාන පෙළ:** උසස් ප්‍රමිතියෙන් යුත් නිෂ්පාදන ඉක්මනින් දිවයින පුරා බෙදාහැරීම. ඔබේ පළමු ඇණවුමට විශේෂ වට්ටමක් ලබාගන්න අදම **WhatsApp** පණිවිඩයක් එවන්න.\n- **CTA:** *WhatsApp පණිවිඩයක් එවන්න*\n\n#### දැන්වීම 2 — පාරිභෝගික විශ්වාසය (Social Proof)\n- **ශීර්ෂය:** 500+ සතුටුදායක පාරිභෝගිකයන්ගේ තේරීම\n- **ප්‍රධාන පෙළ:** "සුපිරි ප්‍රමිතිය, නියමිත වේලාවටම ලැබුණා!" — ඔබත් අදම අත්විඳින්න.\n- **CTA:** *දැන්ම ඇණවුම් කරන්න*\n\n#### දැන්වීම 3 — තත්පර 15 TikTok / Reels ස්ක්‍රිප්ට්\n1. **0–3s:** "තවමත් මේ සඳහා වැඩිපුර මුදල් වියදම් කරනවාද?"\n2. **3–10s:** නිෂ්පාදනයේ ප්‍රධාන වාසි 3ක් කෙටියෙන් පෙන්වන්න.\n3. **10–15s:** "විස්තර සඳහා WhatsApp හරහා 'INFO' ලෙස එවන්න!"\n\n**Targeting:** කොළඹ, මහනුවර, ගාල්ල, යාපනය · වයස 21–48 · උනන්දුව: Online Shopping, Small Business, Entrepreneurship.`;
      } else {
        text = `### High-Converting Ad Pack (Meta, Instagram & TikTok)\n\n#### Ad Variant 1 — Problem / Solution\n- **Hook:** Tired of overpaying for slow service? Switch to smarter, faster results.\n- **Body:** Trusted quality, transparent pricing, and island-wide delivery. Message us on **WhatsApp** today and unlock your launch offer before it closes.\n- **CTA:** *Send WhatsApp Message*\n\n#### Ad Variant 2 — Social Proof & Trust\n- **Hook:** Join 500+ happy customers upgrading this month.\n- **Body:** *"Fast delivery, reliable quality, and great support!"* See why growing families and businesses recommend us first.\n- **CTA:** *Shop Now / Claim Offer*\n\n#### Ad Variant 3 — 15-Second TikTok / Reels Script\n1. **0–3s (Pattern Interrupt):** *"Stop wasting half your budget on ads that don't convert..."*\n2. **3–10s (Show Proof):** Quick cut of product/result + 3 bullet overlays.\n3. **10–15s (CTA):** *"Comment 'INFO' or tap WhatsApp below for our starter guide!"*\n\n#### Recommended Targeting & Testing\n- **Geo:** Colombo, Jaffna, Kandy, Galle, Negombo (run separate ad sets per language for lower CPM).\n- **Test Matrix:** Run **3 hooks × 2 visuals** for 4 days, then double down on the lowest Cost-Per-Message.`;
      }
      return { text: text + buildTrilingualSampleBlock() + docNote, detectedLang: lang, provider: "ChelvaSmart Local" };
    }

    // 6. Content & SEO mode
    if (modeId === "content" || /(content|calendar|seo|keyword|reel|post|உள்ளடக்கம்|අන්තර්ගතය|අන්තර්ගත)/i.test(lower)) {
      let text = "";
      if (lang === "ta") {
        text = `### 7-நாள் சமூக ஊடக & SEO உள்ளடக்கத் திட்டம்\n\n| நாள் | வடிவம் | தலைப்பு / யோசனை | அழைப்பு (CTA) |\n|---|---|---|---|\n| திங்கள் | Reel / TikTok | வாடிக்கையாளரின் பொதுவான பிரச்சனை & விரைவு தீர்வு | சேமிக்கவும் (Save) |\n| செவ்வாய் | Carousel | 3 காரணங்கள் ஏன் எங்களைத் தேர்வு செய்ய வேண்டும் | பகிரவும் (Share) |\n| புதன் | Story Poll | "உங்களுக்கு தமிழ் / சிங்களம் / ஆங்கிலம் எது வசதி?" | வாக்களிக்கவும் |\n| வியாழன் | வீடியோ | Behind-the-scenes / தயாரிப்பு தரம் | கருத்து தெரிவிக்கவும் |\n| வெள்ளி | சான்று (Proof) | வாடிக்கையாளர் விமர்சனம் + முடிவு | WhatsApp செய்யவும் |\n| சனி | சலுகை போஸ்ட் | வார இறுதி சிறப்பு தொகுப்பு | இப்போது ஆர்டர் |\n| ஞாயிறு | கல்வி பதிவு | பயனுள்ள 3 வணிக / சேமிப்பு டிப்ஸ் | Follow செய்க |\n\n### SEO & Hashtag தொகுப்பு\n\`#SriLankaBusiness\` \`#TamilBusiness\` \`#DigitalMarketingSL\` \`#ChelvaSmart\` \`#SupportLocalSL\``;
      } else if (lang === "si") {
        text = `### දින 7ක සමාජ මාධ්‍ය සහ SEO අන්තර්ගත දින දර්ශනය\n\n| දිනය | ආකෘතිය | අදහස | CTA |\n|---|---|---|---|\n| සඳුදා | Reel / TikTok | පාරිභෝගික ගැටලුවක් සහ ඉක්මන් විසඳුම | Save කරගන්න |\n| අඟහරුවාදා | Carousel | අපව තෝරාගත යුතු හේතු 3ක් | Share කරන්න |\n| බදාදා | Story Poll | "ඔබට කැමති සිංහල / දෙමළ / ඉංග්‍රීසි කුමක්ද?" | Vote කරන්න |\n| බ්‍රහස්පතින්දා | වීඩියෝ | Behind-the-scenes / නිෂ්පාදන ක්‍රියාවලිය | Comment කරන්න |\n| සිකුරාදා | සාක්ෂි | පාරිභෝගික සමාලෝචනයක් | WhatsApp කරන්න |\n| සෙනසුරාදා | දීමනාව | සති අන්ත විශේෂ පැකේජය | ඇණවුම් කරන්න |\n| ඉරිදා | උපදෙස් | ප්‍රයෝජනවත් ව්‍යාපාරික කරුණු 3ක් | Follow කරන්න |\n\n### SEO & Hashtags\n\`#SriLankaBusiness\` \`#SinhalaBusiness\` \`#DigitalMarketingSL\` \`#ChelvaSmart\` \`#LankaEntrepreneurs\``;
      } else {
        text = `### 7-Day Content & SEO Growth Calendar\n\n| Day | Format | Concept | CTA |\n|---|---|---|---|\n| Mon | Reel / TikTok | Solve 1 common customer pain point in 20s | Save for later |\n| Tue | Carousel | 3 mistakes costing local businesses sales | Share with a friend |\n| Wed | Story Poll | Ask audience preference (EN / தமிழ் / සිංහල) | Vote & DM |\n| Thu | Video | Behind-the-scenes proof of quality | Comment "GUIDE" |\n| Fri | Social Proof | Customer result screenshot or review clip | Message on WhatsApp |\n| Sat | Offer Post | Weekend bundle or limited funding milestone | Order / Support Now |\n| Sun | Educational | Quick funding tip or marketing breakdown | Follow for weekly tips |\n\n### Starter SEO Keywords & Hashtags\n- **Keywords:** *digital marketing Sri Lanka, SME funding guide, Tamil Sinhala ads, WhatsApp marketing funnel, social media ROI*\n- **Hashtags:** \`#SriLankaBusiness\` \`#DigitalMarketingSL\` \`#StartupFunding\` \`#ChelvaSmart\` \`#SMEGrowth\``;
      }
      return { text: text + (trilingualPack ? buildTrilingualSampleBlock() : "") + docNote, detectedLang: lang, provider: "ChelvaSmart Local" };
    }

    // 7. Pitch & Proposals mode (or default fallback)
    let text = "";
    if (lang === "ta") {
      text = `### மானிய முன்மொழிவு & Pitch Deck கட்டமைப்பு\n\n**திட்டத்தின் பெயர்:** [உங்கள் வணிகம் / திட்டத்தின் பெயர்]\n**மொழி:** தமிழ் · சிங்களம் · ஆங்கிலம்\n\n#### 1. சுருக்கம் (Executive Summary)\nஎங்கள் திட்டம் உள்ளூர் சமூகத்தின் முக்கியத் தேவையைத் தீர்த்து, டிஜிட்டல் மார்க்கெட்டிங் மூலம் அளவிடக்கூடிய வருவாயை உருவாக்குகிறது. கோரப்படும் நிதி விற்பனை வளர்ச்சி, வேலைவாய்ப்பு மற்றும் நீடித்த வளர்ச்சிக்கு நேரடியாகப் பயன்படுத்தப்படும்.\n\n#### 2. நிதிப் பயன்பாட்டு திட்டம்\n- **40%** — தயாரிப்பு / தொழில்நுட்ப மேம்பாடு\n- **35%** — டிஜிட்டல் விளம்பரம் (Meta, Google, TikTok)\n- **25%** — செயல்பாடுகள் & அவசர இருப்பு\n\n#### 3. 8-ஸ்லைடு முதலீட்டாளர் Pitch Deck\n1. அறிமுகம் & நோக்கம்\n2. பிரச்சனை\n3. உங்கள் தீர்வு\n4. சந்தை அளவு & வாடிக்கையாளர்கள்\n5. இதுவரை அடைந்த முன்னேற்றம் (Traction)\n6. மார்க்கெட்டிங் & விற்பனை மாடல்\n7. குழு (Team)\n8. **நிதி தேவை (The Ask)** & 12-மாத இலக்கு`;
    } else if (lang === "si") {
      text = `### ප්‍රදාන යෝජනාව (Grant Proposal) & Pitch Deck සැලැස්ම\n\n**ව්‍යාපෘතියේ නම:** [ඔබේ ව්‍යාපාරයේ නම]\n**භාෂා:** සිංහල · දෙමළ · ඉංග්‍රීසි\n\n#### 1. විධායක සාරාංශය (Executive Summary)\nමෙම ව්‍යාපෘතිය දේශීය වෙළඳපොළේ ප්‍රධාන ගැටලුවකට විසඳුමක් ලබාදෙමින්, ඩිජිටල් අලෙවිකරණය හරහා තිරසාර ආදායමක් ගොඩනගයි. ඉල්ලා සිටින අරමුදල් පාරිභෝගික වර්ධනය සහ නිෂ්පාදන ශක්තිමත් කිරීම සඳහා ඍජුව යොදවනු ලැබේ.\n\n#### 2. අරමුදල් භාවිතය\n- **40%** — නිෂ්පාදන / තාක්ෂණ සංවර්ධනය\n- **35%** — ඩිජිටල් දැන්වීම් (Meta, Google, TikTok)\n- **25%** — මෙහෙයුම් සහ ආරක්ෂිත සංචිතය\n\n#### 3. ස්ලයිඩ 8ක Pitch Deck\n1. දැක්ම සහ හඳුන්වාදීම\n2. ගැටලුව\n3. විසඳුම\n4. වෙළඳපොළ අවස්ථාව\n5. දැනට ලබා ඇති ප්‍රගතිය (Traction)\n6. අලෙවිකරණ සහ ආදායම් මාදිලිය\n7. කණ්ඩායම\n8. **අරමුදල් ඉල්ලීම (The Ask)** සහ මාස 12 ඉලක්ක`;
    } else {
      text = `### Executive Proposal & 8-Slide Pitch Framework\n\n**Project:** [Your Business / Campaign Name]  \n**Markets:** Trilingual audience (English · தமிழ் · සිංහල)\n\n#### Executive Summary\nWe solve a clear market gap with a lean, measurable digital growth engine. Funding requested will directly expand inventory/delivery capacity and fuel high-ROAS customer acquisition across Meta, Google, TikTok, and WhatsApp Business.\n\n#### Proposed Use of Funds\n- **40%** — Product, delivery, or core platform readiness\n- **35%** — Performance digital marketing & trilingual creatives\n- **25%** — Operations, customer support & contingency reserve\n\n#### 8-Slide Investor / Grant Deck Outline\n1. **Cover & Vision** — One-line promise\n2. **The Problem** — Who feels it and what it costs\n3. **Your Solution** — Simple demo or offer breakdown\n4. **Market Opportunity** — Local & diaspora reach\n5. **Traction & Proof** — Early sales, waitlist, or testimonials\n6. **Digital Marketing Engine** — CAC, LTV, channels & ROAS targets\n7. **Team & Execution** — Why you will win\n8. **The Ask & Milestones** — Exact amount, timeline & measurable impact\n\n> **Tip:** Open **Settings** and paste a **Gemini API key** anytime to unlock fully custom, real-time AI drafting in natural Tamil, Sinhala, and English!`;
    }
    return { text: text + (trilingualPack ? buildTrilingualSampleBlock() : "") + docNote, detectedLang: lang, provider: "ChelvaSmart Local" };
  }

  async function callGemini({ messages, systemPrompt, settings }) {
    const model = settings.geminiModel || "gemini-2.5-flash";
    const key = settings.geminiKey.trim();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;

    const contents = messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.7 },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Gemini API error (${res.status}): ${errBody.slice(0, 200)}`);
    }
    const data = await res.json();
    const text =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") ||
      "No response returned by Gemini.";
    return { text, provider: `Gemini (${model})` };
  }

  async function callOpenAICompat({ messages, systemPrompt, settings }) {
    const base = (settings.openaiBase || "https://api.openai.com/v1").replace(/\/+$/, "");
    const model = settings.openaiModel || "gpt-4o-mini";
    const key = settings.openaiKey.trim();

    const payloadMessages = [
      { role: "system", content: systemPrompt },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const res = await fetch(`${base}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model,
        messages: payloadMessages,
        temperature: 0.7,
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`API error (${res.status}): ${errBody.slice(0, 200)}`);
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content || "No response returned by API.";
    return { text, provider: model };
  }

  async function generateReply({ message, history, modeId, uiLang, trilingualPack, settings, docs }) {
    const detectedLang = detectLanguage(message, uiLang);
    const systemPrompt = buildSystemPrompt(modeId, detectedLang, trilingualPack, settings, docs);

    if (settings.provider === "gemini" && settings.geminiKey) {
      const res = await callGemini({
        messages: [...history.slice(-10), { role: "user", content: message }],
        systemPrompt,
        settings,
      });
      return { ...res, detectedLang };
    }

    if (settings.provider === "openai" && settings.openaiKey) {
      const res = await callOpenAICompat({
        messages: [...history.slice(-10), { role: "user", content: message }],
        systemPrompt,
        settings,
      });
      return { ...res, detectedLang };
    }

    // Smooth micro-delay so local replies feel responsive & conversational
    await new Promise((r) => setTimeout(r, 260));
    return generateLocalResponse({
      message,
      modeId,
      lang: detectedLang,
      trilingualPack,
      settings,
      docs,
    });
  }

  async function testConnection(settings) {
    if (settings.provider === "smart") {
      return { ok: true, message: "Built-in Smart Mode is active and ready (no API key needed)." };
    }
    const reply = await generateReply({
      message: "Reply with exactly: OK",
      history: [],
      modeId: "funding",
      uiLang: "en",
      trilingualPack: false,
      settings,
      docs: [],
    });
    return { ok: true, message: `Connected successfully via ${reply.provider}.` };
  }

  window.CHELVA_ENGINE = {
    CURRENCY_SYMBOLS,
    formatMoney,
    detectLanguage,
    generateReply,
    testConnection,
  };
})();
