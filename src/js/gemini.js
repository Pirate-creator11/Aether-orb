// js/gemini.js
// Groq & Gemini client with 2-key failover, real Indian local MRP price calibration, study chatbot & chapter notes.

const PRICE_TRACKER_KEY = "AETHER_PRICE_TRACKER_V1";
const exhaustedGroqKeyIndices = new Set();

export function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function notifyToast(message) {
  if (typeof window.showToast === "function") {
    window.showToast(message);
  }
}

function getAppState() {
  if (!window.appState) {
    window.appState = {
      conversationHistory: [],
      voiceMode: "ultra-brief",
      language: "en-US"
    };
  }
  if (!Array.isArray(window.appState.conversationHistory)) {
    window.appState.conversationHistory = [];
  }
  return window.appState;
}

function getProvider() {
  return String(window.AETHER_ENV?.PROVIDER || "groq").trim().toLowerCase();
}

function getGroqKeys() {
  const list = Array.isArray(window.AETHER_ENV?.GROQ_API_KEYS)
    ? window.AETHER_ENV.GROQ_API_KEYS.map((k) => String(k || "").trim()).filter(Boolean)
    : [];
  const single = String(window.AETHER_ENV?.GROQ_API_KEY || "").trim();
  if (single && !list.includes(single)) {
    list.unshift(single);
  }
  return list.filter((k) => !k.startsWith("PASTE_YOUR_") && !k.includes("PASTE_KEY_"));
}

function getApiKey(provider) {
  if (provider === "groq") {
    const keys = getGroqKeys();
    return keys[0] || "";
  }
  const key = String(window.AETHER_ENV?.GEMINI_API_KEY || "").trim();
  return key.startsWith("PASTE_YOUR_") ? "" : key;
}

function getModelName(provider, hasImage = false) {
  if (provider === "groq") {
    if (hasImage) {
      return String(
        window.AETHER_ENV?.GROQ_VISION_MODEL ||
          window.AETHER_ENV?.GROQ_MODEL ||
          "qwen/qwen3.8-27b"
      ).trim();
    }
    return String(
      window.AETHER_ENV?.GROQ_TEXT_MODEL ||
        window.AETHER_ENV?.GROQ_MODEL ||
        "openai/gpt-oss-20b"
    ).trim();
  }
  return String(window.AETHER_ENV?.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
}

export function getTrackedPrices() {
  try {
    const raw = localStorage.getItem(PRICE_TRACKER_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

export function recordTrackedPrice(itemName, priceNote) {
  const cleanName = String(itemName || "").trim();
  const cleanPrice = String(priceNote || "").trim();
  if (!cleanName || !cleanPrice) return null;

  const list = getTrackedPrices();
  const key = cleanName.toLowerCase();
  const previous = list.find(
    (entry) => entry.name.toLowerCase().includes(key) || key.includes(entry.name.toLowerCase())
  );

  const entry = {
    id: String(Date.now()),
    name: cleanName,
    price: cleanPrice,
    previousPrice: previous ? previous.price : null,
    checkedAt: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
  };

  list.unshift(entry);
  try {
    localStorage.setItem(PRICE_TRACKER_KEY, JSON.stringify(list.slice(0, 30)));
  } catch (_) {}
  return entry;
}

function pushConversationTurn(role, text) {
  const state = getAppState();
  state.conversationHistory.push({
    role,
    parts: [{ text }]
  });
  if (state.conversationHistory.length > 12) {
    state.conversationHistory = state.conversationHistory.slice(-12);
  }
}

function renderSpotlight(question, answerText, sources = []) {
  const questionEl = document.getElementById("pinnedQuestionPreview");
  const answerEl = document.getElementById("pinnedAnswerText");
  const sourcesEl = document.getElementById("pinnedSourcesContainer");
  const chatEl = document.getElementById("chatContainer");

  if (questionEl) questionEl.textContent = question || "Prompt";
  if (answerEl) answerEl.textContent = answerText;

  if (sourcesEl) {
    sourcesEl.innerHTML = "";
    for (const src of sources.slice(0, 4)) {
      if (!src.uri) continue;
      const link = document.createElement("a");
      link.href = src.uri;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      link.className =
        "text-[11px] font-mono px-2 py-0.5 rounded-lg bg-cyan-500/10 border border-cyan-400/30 text-cyan-300 hover:bg-cyan-500/20 truncate max-w-[200px]";
      link.textContent = src.title || "Source";
      sourcesEl.appendChild(link);
    }
  }

  if (chatEl) {
    const card = document.createElement("div");
    card.className = "rounded-xl bg-slate-900/75 border border-slate-800 p-2.5 flex flex-col gap-1";
    card.innerHTML = `
      <div class="text-[11px] font-mono text-cyan-300 font-semibold">${escapeHtml(question || "Query")}</div>
      <div class="text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">${escapeHtml(answerText)}</div>
    `;
    const headerLabel = chatEl.firstElementChild;
    if (headerLabel && headerLabel.nextSibling) {
      chatEl.insertBefore(card, headerLabel.nextSibling);
    } else {
      chatEl.appendChild(card);
    }
  }
}

function buildSystemPrompt(mode, voiceMode) {
  if (mode === "price-scan") {
    return [
      "You are AETHER ORB, a realistic Indian local retail & MRP price estimator.",
      "CRITICAL PRICING RULES (never overestimate):",
      "1. Ignore any human hand holding the item.",
      "2. First check if a printed MRP, brand (e.g., Camlin, Nataraj, Apsara, Classmate, Cello, Reynolds, Flair, Milton, boAt), or size/ml/grams is visible.",
      "3. NEVER convert US Amazon prices ($3-$5 = ₹250+) into INR. Use actual single-unit Indian stationery/kirana/retail shop MRP:",
      "   - Plastic/wooden ruler (15cm/30cm): ₹5-₹15 (metal steel ruler: ₹20-₹40)",
      "   - Ball/gel pen: ₹5-₹20 | Wooden pencil: ₹5-₹10 | Eraser/sharpener: ₹5-₹10",
      "   - Single notebook / long book: ₹30-₹90 | Geometry box: ₹60-₹150",
      "   - Plastic water bottle / snack pack / soap: ₹10-₹120 | Insulated steel flask: ₹350-₹900",
      "   - Wired earphones: ₹250-₹700 | TWS earbuds: ₹900-₹2,500 | Smartphone: ₹8,000-₹75,000",
      "4. Output strictly in these 3 short lines:",
      "Product: <Exact Single Item Name, Brand & Size>",
      "Estimated Price: ₹<low>-₹<high> (approx. $<low>-$<high> USD) | Confidence: <High if label visible / Medium if unbranded>",
      "Note: <1 short line on single-unit Indian shop MRP or comparison with prior tracked price>"
    ].join("\n");
  }

  if (mode === "object-scan") {
    return "You are AETHER ORB in Object Identification mode. Ignore any hand holding the object. State the exact single item name, visible brand/text, color, material, and primary use in 2-3 clear sentences.";
  }

  if (mode === "chapter-notes") {
    return [
      "You are AETHER ORB, an expert academic tutor creating clean, exam-ready chapter notes.",
      "Structure the notes clearly with these sections:",
      "1. Chapter Overview (2-3 crisp lines)",
      "2. Key Definitions & Terms (bulleted)",
      "3. Core Concepts & Explanation (clear, easy-to-revise points)",
      "4. Important Formulas / Rules / Examples",
      "5. Quick Exam Revision Points (3-5 high-yield takeaways)",
      "Keep explanations accurate, student-friendly, and well-organized."
    ].join("\n");
  }

  if (mode === "translate") {
    return "You are AETHER ORB in Translation mode. Translate accurately while preserving tone and meaning. Output only the clean translation.";
  }

  if (mode === "lang-detect") {
    return "You are AETHER ORB in Language Recognition mode. Identify the language(s) and script clearly and concisely.";
  }

  const lengthGuide =
    voiceMode === "ultra-brief"
      ? "Keep everyday replies clear and concise (3-5 sentences), unless the user asks for step-by-step solutions, notes, or detailed explanations."
      : "Give a thorough, clear, well-structured explanation with examples where helpful.";

  return `You are AETHER ORB, an intelligent, friendly study companion and conversational AI chatbot. Help students understand concepts step by step, answer general knowledge and coding questions, remember earlier turns in the conversation, and suggest helpful follow-up checks when studying. ${lengthGuide}`;
}

function isDailyQuotaExhausted(message = "") {
  return /tokens per day|\btpd\b|requests per day|\brpd\b|daily limit|quota exceeded/i.test(message);
}

function isMinuteRateLimited(status, message = "") {
  return status === 429 || /429|rate limit|tokens per minute|\btpm\b|requests per minute|\brpm\b/i.test(message);
}

async function postJsonOnce(url, payload, headers, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    clearTimeout(timer);

    if (!res.ok) {
      let errMessage = `HTTP ${res.status}`;
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) errMessage = errJson.error.message;
      } catch (_) {}
      const err = new Error(errMessage);
      err.status = res.status;
      throw err;
    }
    return await res.json();
  } catch (err) {
    clearTimeout(timer);
    if (err?.name === "AbortError") {
      throw new Error("Request timed out");
    }
    throw err;
  }
}

async function callGroq({ apiKey, model, systemPrompt, history, promptText, imageBase64, maxTokens }) {
  const endpoint = "https://api.groq.com/openai/v1/chat/completions";
  const keys = getGroqKeys();
  const pool = keys.length ? keys : [apiKey].filter(Boolean);

  if (pool.length > 1 && exhaustedGroqKeyIndices.size >= pool.length) {
    exhaustedGroqKeyIndices.clear();
  }

  const orderedIndices = [
    ...pool.map((_, idx) => idx).filter((idx) => !exhaustedGroqKeyIndices.has(idx)),
    ...pool.map((_, idx) => idx).filter((idx) => exhaustedGroqKeyIndices.has(idx))
  ];

  const priorMessages = imageBase64
    ? []
    : history.map((turn) => ({
        role: turn.role === "model" ? "assistant" : "user",
        content: turn.parts?.[0]?.text || ""
      }));

  const userContent = [];
  if (imageBase64) {
    const dataUrl = imageBase64.startsWith("data:")
      ? imageBase64
      : `data:image/jpeg;base64,${imageBase64}`;
    userContent.push({
      type: "image_url",
      image_url: { url: dataUrl }
    });
  }
  userContent.push({
    type: "text",
    text: promptText || "Hello!"
  });

  let lastError = new Error("No Groq API key configured");

  for (let i = 0; i < orderedIndices.length; i += 1) {
    const keyIdx = orderedIndices[i];
    const activeKey = pool[keyIdx];
    const hasAnotherKey = i < orderedIndices.length - 1;

    try {
      const data = await postJsonOnce(
        endpoint,
        {
          model,
          temperature: imageBase64 ? 0.05 : 0.4,
          max_tokens: maxTokens,
          messages: [
            { role: "system", content: systemPrompt },
            ...priorMessages,
            { role: "user", content: userContent }
          ]
        },
        {
          "Content-Type": "application/json",
          Authorization: `Bearer ${activeKey}`
        },
        30000
      );

      const answerText = data?.choices?.[0]?.message?.content?.trim() || "No response text returned.";
      return { answerText, sources: [] };
    } catch (err) {
      lastError = err;
      const msg = err?.message || "";
      const dailyOut = isDailyQuotaExhausted(msg);
      const rateHit = dailyOut || isMinuteRateLimited(err?.status, msg);

      if (dailyOut && pool.length > 1) {
        exhaustedGroqKeyIndices.add(keyIdx);
      }

      if (!rateHit || !hasAnotherKey) {
        throw lastError;
      }

      notifyToast(
        dailyOut
          ? `Key ${keyIdx + 1} hit daily limit — using Key ${orderedIndices[i + 1] + 1}`
          : `Key ${keyIdx + 1} rate-limited — switching to Key ${orderedIndices[i + 1] + 1}...`
      );
    }
  }

  throw lastError;
}

async function callGemini({ apiKey, model, systemPrompt, history, promptText, imageBase64 }) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const userParts = [];
  if (imageBase64) {
    const cleanBase64 = imageBase64.includes(",") ? imageBase64.split(",")[1] : imageBase64;
    userParts.push({
      inline_data: { mime_type: "image/jpeg", data: cleanBase64 }
    });
  }
  userParts.push({ text: promptText || "Hello!" });

  const contents = imageBase64
    ? [{ role: "user", parts: userParts }]
    : [...history, { role: "user", parts: userParts }];

  const data = await postJsonOnce(
    endpoint,
    {
      system_instruction: { parts: [{ text: systemPrompt }] },
      contents,
      tools: [{ google_search: {} }]
    },
    { "Content-Type": "application/json" },
    30000
  );

  const candidate = data?.candidates?.[0];
  const answerText =
    (candidate?.content?.parts || []).map((p) => p.text || "").join("").trim() ||
    "No response text returned.";

  const sources = (candidate?.groundingMetadata?.groundingChunks || [])
    .map((c) => ({ title: c?.web?.title || "", uri: c?.web?.uri || "" }))
    .filter((s) => s.uri);

  return { answerText, sources };
}

export async function askGemini({
  promptText,
  imageBase64 = null,
  displayLabel = null,
  mode = "chat",
  maxTokens = 650
}) {
  const provider = getProvider();
  const apiKey = getApiKey(provider);
  const label = displayLabel || promptText || "Prompt";

  if (!apiKey) {
    const msg =
      provider === "groq"
        ? "Add your Groq API key in SETTINGS first."
        : "Add your Gemini API key in SETTINGS first.";
    renderSpotlight(label, msg);
    notifyToast(msg);
    return msg;
  }

  const state = getAppState();
  const model = getModelName(provider, Boolean(imageBase64));
  const systemPrompt = buildSystemPrompt(mode, state.voiceMode);

  renderSpotlight(label, "Thinking...");

  try {
    const result =
      provider === "groq"
        ? await callGroq({
            apiKey,
            model,
            systemPrompt,
            history: state.conversationHistory,
            promptText,
            imageBase64,
            maxTokens
          })
        : await callGemini({
            apiKey,
            model,
            systemPrompt,
            history: state.conversationHistory,
            promptText,
            imageBase64
          });

    if (!imageBase64 && (mode === "chat" || mode === "chapter-notes")) {
      pushConversationTurn("user", promptText);
      pushConversationTurn("model", result.answerText);
    }

    renderSpotlight(label, result.answerText, result.sources);

    if (state.voiceMode !== "mute" && typeof window.speakOut === "function") {
      window.speakOut(result.answerText);
    }

    return result.answerText;
  } catch (err) {
    const errMsg = `API Error (${provider}): ${err.message || "Request failed"}`;
    renderSpotlight(label, errMsg);
    notifyToast(errMsg);
    return errMsg;
  }
}