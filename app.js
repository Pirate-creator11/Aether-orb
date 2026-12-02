// js/app.js
// Wires AETHER ORB study chatbot, chapter notes, calibrated price tracker & floating mind maps.

import { initOrb, setOrbTheme, setOrbActivity } from "./orb.js";
import {
  toggleCamera,
  flipCamera,
  toggleGestureAutoTrigger,
  captureFrameBase64,
  openFaceModal,
  closeFaceModal,
  saveCurrentFaceProfile,
  renderSavedFacesList
} from "./vision.js";
import { initVoiceInput, speakOut, stopSpeaking } from "./voice.js";
import { askGemini, getTrackedPrices, recordTrackedPrice } from "./gemini.js";
import { applyEnv, hasAnyKey, openSettings, closeSettings, saveSettings } from "./settings.js";

applyEnv();

let toastTimer = null;

window.appState = {
  orbTheme: "cyan",
  voiceMode: "ultra-brief",
  language: "en-US",
  conversationHistory: [],
  lastAnswer: "",
  lastTopic: "",
  lastMindMapText: ""
};

window.showToast = function showToast(message) {
  const banner = document.getElementById("toastBanner");
  if (!banner) return;
  banner.textContent = message;
  banner.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    banner.classList.add("hidden");
  }, 3200);
};

function recordLastAnswer(reply, topic = "") {
  if (typeof reply === "string" && reply.trim() && !reply.startsWith("API Error")) {
    window.appState.lastAnswer = reply.trim();
    if (topic) window.appState.lastTopic = topic;
  }
}

function renderFloatingMindMap(title, rawText) {
  const card = document.getElementById("floatingMindMap");
  const titleEl = document.getElementById("floatingMindMapTitle");
  const bodyEl = document.getElementById("floatingMindMapBody");
  if (!card || !bodyEl) return;

  window.appState.lastMindMapText = rawText || "";
  if (titleEl) titleEl.textContent = `MIND MAP // ${title || "CHAPTER"}`;

  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const branches = [];
  let current = { heading: "Key Overview", points: [] };

  for (const line of lines) {
    const cleaned = line.replace(/^[-*•#\d.)]+\s*/, "").trim();
    if (!cleaned) continue;
    if (/^[A-Za-z0-9\s/&-]{3,46}:$/.test(line)) {
      if (current.points.length || branches.length === 0) {
        branches.push(current);
      }
      current = { heading: line.replace(/:$/, "").trim(), points: [] };
    } else {
      current.points.push(cleaned);
    }
  }
  if (current.points.length || branches.length === 0) {
    branches.push(current);
  }

  bodyEl.innerHTML = "";
  for (const branch of branches.slice(0, 6)) {
    const node = document.createElement("div");
    node.className = "rounded-xl bg-slate-900/80 border border-cyan-500/25 p-2.5 flex flex-col gap-1";

    const h = document.createElement("div");
    h.className = "font-mono text-[11px] font-bold text-cyan-300";
    h.textContent = branch.heading;
    node.appendChild(h);

    const ul = document.createElement("ul");
    ul.className = "list-disc list-inside text-slate-200 space-y-0.5 text-[11px] leading-snug";
    for (const pt of branch.points.slice(0, 5)) {
      const li = document.createElement("li");
      li.textContent = pt;
      ul.appendChild(li);
    }
    node.appendChild(ul);
    bodyEl.appendChild(node);
  }

  card.classList.remove("hidden");
}

window.closeFloatingMindMap = function closeFloatingMindMap() {
  const card = document.getElementById("floatingMindMap");
  if (card) card.classList.add("hidden");
};

window.copyMindMapText = async function copyMindMapText() {
  const text = window.appState?.lastMindMapText || "";
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    window.showToast("Mind map copied to clipboard");
  } catch (_) {
    window.showToast("Could not copy mind map");
  }
};

window.copyLastAnswer = async function copyLastAnswer() {
  const text =
    (window.appState?.lastAnswer || "").trim() ||
    (document.getElementById("pinnedAnswerText")?.textContent || "").trim();
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    window.showToast("Response / notes copied");
  } catch (_) {
    window.showToast("Could not copy text");
  }
};

function setupDraggableMindMap() {
  const card = document.getElementById("floatingMindMap");
  const handle = document.getElementById("mindMapDragHandle");
  if (!card || !handle) return;

  let dragging = false;
  let offsetX = 0;
  let offsetY = 0;

  handle.addEventListener("pointerdown", (e) => {
    if (e.target.closest("button")) return;
    dragging = true;
    handle.setPointerCapture(e.pointerId);
    const rect = card.getBoundingClientRect();
    offsetX = e.clientX - rect.left;
    offsetY = e.clientY - rect.top;
    card.style.width = `${rect.width}px`;
    card.style.left = `${rect.left}px`;
    card.style.top = `${rect.top}px`;
    card.style.bottom = "auto";
    card.style.right = "auto";
  });

  handle.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    const maxX = Math.max(8, window.innerWidth - card.offsetWidth - 8);
    const maxY = Math.max(8, window.innerHeight - card.offsetHeight - 8);
    card.style.left = `${Math.min(maxX, Math.max(8, e.clientX - offsetX))}px`;
    card.style.top = `${Math.min(maxY, Math.max(8, e.clientY - offsetY))}px`;
  });

  const stop = () => { dragging = false; };
  handle.addEventListener("pointerup", stop);
  handle.addEventListener("pointercancel", stop);
}

function extractAndTrackPrice(replyText) {
  if (!replyText || replyText.startsWith("API Error")) return;

  const productLine = replyText.match(/^Product:\s*(.+)$/im);
  const priceLine = replyText.match(/^Estimated Price:\s*(.+)$/im);

  const priceMatch = (priceLine ? priceLine[1] : replyText).match(
    /(?:₹|INR\s?|Rs\.?\s?)\s?\d[\d,.]*(?:\s?[-–to]+\s?(?:₹|INR\s?|Rs\.?\s?)?\s?\d[\d,.]*)?/i
  );
  if (!priceMatch) return;

  const itemLabel = (
    productLine
      ? productLine[1]
      : (replyText.split(/[.!\n]/)[0] || "Scanned Product").replace(
          /^(this is|i see|it looks like|the object is|the product is|object:|product:)\s*/i,
          ""
        )
  )
    .slice(0, 52)
    .trim();

  const tracked = recordTrackedPrice(itemLabel || "Scanned Product", priceMatch[0].trim());

  if (tracked && tracked.previousPrice) {
    window.showToast(`Tracked ${tracked.name}: ${tracked.price} (prev: ${tracked.previousPrice})`);
  } else if (tracked) {
    window.showToast(`Tracked ${tracked.name}: ${tracked.price}`);
  }
}

async function runVisionTask(
  promptText,
  {
    centerCrop = true,
    displayLabel = "Scan",
    mode = "object-scan",
    trackPrice = false,
    delayForHandClear = false,
    mindMap = false,
    maxTokens = 320,
    maxWidth = 640,
    quality = 0.8
  } = {}
) {
  if (delayForHandClear) {
    window.showToast("Lower hand — capturing in 0.5s...");
    await new Promise((r) => setTimeout(r, 500));
  }

  const imageBase64 = captureFrameBase64({ centerCrop, maxWidth, quality });
  if (!imageBase64 && !mindMap && mode !== "chapter-notes") {
    window.showToast("Start the camera first to scan a product or page.");
    return;
  }

  setOrbActivity("thinking");
  const reply = await askGemini({ promptText, imageBase64, displayLabel, mode, maxTokens });
  setOrbActivity("idle");

  recordLastAnswer(reply, displayLabel);
  if (trackPrice) {
    extractAndTrackPrice(reply);
  }
  if (mindMap && reply && !reply.startsWith("API Error")) {
    renderFloatingMindMap(displayLabel, reply);
  }
}

window.identifyMainObject = async function identifyMainObject({ delayForHandClear = false } = {}) {
  await runVisionTask(
    "Identify the exact product or object in the center of this image (name, brand/model if visible, color, and material). Ignore any hand in frame.",
    {
      centerCrop: true,
      displayLabel: "Find Object",
      mode: "object-scan",
      trackPrice: false,
      delayForHandClear,
      maxTokens: 240,
      maxWidth: 640,
      quality: 0.8
    }
  );
};

window.scanObjectAndTrackPrice = async function scanObjectAndTrackPrice({ delayForHandClear = false } = {}) {
  const recentPrices = getTrackedPrices().slice(0, 4);
  const historyContext = recentPrices.length
    ? ` Previous tracked items: ${recentPrices.map((p) => `${p.name}: ${p.price}`).join("; ")}.`
    : "";

  await runVisionTask(
    `Examine the object in the center carefully. Read any visible brand, model, or MRP label. Provide an accurate, realistic Indian retail price in INR (₹) and USD ($).${historyContext}`,
    {
      centerCrop: true,
      displayLabel: "Accurate Price Scan",
      mode: "price-scan",
      trackPrice: true,
      delayForHandClear,
      maxTokens: 240,
      maxWidth: 640,
      quality: 0.82
    }
  );
};

window.generateChapterNotes = async function generateChapterNotes(explicitTopic = "") {
  const inputEl = document.getElementById("promptInput");
  const typed = (explicitTopic || inputEl?.value || "").trim();
  if (inputEl && explicitTopic) inputEl.value = "";

  const camFrame = typed
    ? null
    : captureFrameBase64({ centerCrop: false, maxWidth: 640, quality: 0.8 });

  const topicTitle = typed || (camFrame ? "Scanned Textbook Chapter" : window.appState.lastTopic || "Current Study Topic");

  const promptText = typed
    ? `Make complete, well-structured study notes for the chapter/topic: "${typed}". Include Chapter Overview, Key Definitions, Core Concepts, Important Formulas/Examples, and Quick Revision Points.`
    : camFrame
      ? "Read the textbook page or study notes shown in this image and turn them into clean, well-structured chapter notes with Key Definitions, Core Concepts, Examples, and Quick Revision Points."
      : `Make complete, well-structured study notes for "${topicTitle}". Include Chapter Overview, Key Definitions, Core Concepts, Important Formulas/Examples, and Quick Revision Points.`;

  setOrbActivity("thinking");
  const reply = await askGemini({
    promptText,
    imageBase64: camFrame,
    displayLabel: `Notes: ${topicTitle.slice(0, 28)}`,
    mode: "chapter-notes",
    maxTokens: 900
  });
  setOrbActivity("idle");

  recordLastAnswer(reply, topicTitle);
};

window.generatePracticeQuiz = async function generatePracticeQuiz() {
  const inputEl = document.getElementById("promptInput");
  const typed = (inputEl?.value || "").trim();
  const topic = typed || window.appState.lastTopic || "the topic we just discussed";

  setOrbActivity("thinking");
  const reply = await askGemini({
    promptText: `Create 4 short exam-style practice questions (2 MCQs with options + 2 short-answer questions) on "${topic}", and put the Answer Key at the bottom.`,
    displayLabel: `Quiz: ${topic.slice(0, 26)}`,
    mode: "chat",
    maxTokens: 650
  });
  setOrbActivity("idle");
  recordLastAnswer(reply, topic);
};

window.detectLanguageFromInput = async function detectLanguageFromInput() {
  const inputVal = (document.getElementById("promptInput")?.value || "").trim();
  const lastAns = (window.appState?.lastAnswer || "").trim();
  const sample = inputVal || lastAns || (document.getElementById("pinnedAnswerText")?.textContent || "").trim();
  if (!sample) {
    window.showToast("Type text or ask a question first.");
    return;
  }

  setOrbActivity("thinking");
  const reply = await askGemini({
    promptText: `Detect the language and script of this text:\n"${sample}"`,
    displayLabel: "Detect Language",
    mode: "lang-detect",
    maxTokens: 120
  });
  setOrbActivity("idle");
  recordLastAnswer(reply);
};

window.translateContent = async function translateContent() {
  const targetLang = document.getElementById("languageSelect")?.value || window.appState.language || "en-US";
  const inputVal = (document.getElementById("promptInput")?.value || "").trim();
  const lastAns = (window.appState?.lastAnswer || "").trim();
  const sourceText = inputVal || lastAns;

  if (!sourceText) {
    window.showToast("Type text to translate or get a response first.");
    return;
  }

  setOrbActivity("thinking");
  const reply = await askGemini({
    promptText: `Translate this text to language code "${targetLang}":\n${sourceText}`,
    displayLabel: `Translate (${targetLang})`,
    mode: "translate",
    maxTokens: 450
  });
  setOrbActivity("idle");
  recordLastAnswer(reply);
};

window.showTrackedPricesSummary = function showTrackedPricesSummary() {
  const list = getTrackedPrices();
  const questionEl = document.getElementById("pinnedQuestionPreview");
  const answerEl = document.getElementById("pinnedAnswerText");

  if (!list.length) {
    window.showToast("No tracked prices saved yet. Use Accurate Price first.");
    return;
  }

  const summary = list
    .slice(0, 8)
    .map(
      (item, idx) =>
        `${idx + 1}. ${item.name} — ${item.price}${item.previousPrice ? ` (prev: ${item.previousPrice})` : ""} [${item.checkedAt}]`
    )
    .join("\n");

  if (questionEl) questionEl.textContent = "Tracked Price Log";
  if (answerEl) answerEl.textContent = summary;
  window.showToast(`Showing ${Math.min(list.length, 8)} tracked items`);
};

window.repeatLastAnswer = function repeatLastAnswer() {
  const fromState = (window.appState?.lastAnswer || "").trim();
  const fromDom = (document.getElementById("pinnedAnswerText")?.textContent || "").trim();
  const text = fromState || fromDom;
  if (!text) return;
  speakOut(text);
  window.showToast("Repeating last response");
};

window.clearHistory = function clearHistory() {
  window.appState.conversationHistory = [];
  window.appState.lastAnswer = "";
  window.appState.lastTopic = "";
  const chatEl = document.getElementById("chatContainer");
  if (!chatEl) return;
  const headerRow = chatEl.firstElementChild;
  chatEl.innerHTML = "";
  if (headerRow) chatEl.appendChild(headerRow);
  window.showToast("Study & scan thread cleared");
};

async function handlePromptSubmission(rawText) {
  const promptText = String(rawText || "").trim();
  if (!promptText) return;

  const inputEl = document.getElementById("promptInput");
  if (inputEl) inputEl.value = "";
  if (inputEl) inputEl.blur();
  document.getElementById("pinnedAnswerCard")?.scrollIntoView({ behavior: "smooth", block: "start" });

  // 1. Check if user asked for chapter/study notes
  const notesMatch = promptText.match(
    /^(?:make|create|write|generate|give)?\s*(?:me\s+)?(?:short\s+|detailed\s+)?notes\s+(?:on|for|about|of)\s+(.+)$/i
  );
  if (notesMatch && notesMatch[1]) {
    await window.generateChapterNotes(notesMatch[1].trim());
    return;
  }

  // 2. Check if user explicitly wants to scan a product on camera
  const wantsCamProductScan = /\b(scan|identify)\b.*\b(product|item|object)\b|\b(price of this|check price)\b/i.test(promptText);
  if (wantsCamProductScan) {
    const camFrame = captureFrameBase64({ centerCrop: true, maxWidth: 640, quality: 0.82 });
    if (camFrame) {
      await window.scanObjectAndTrackPrice({ delayForHandClear: false });
      return;
    }
  }

  // 3. Normal multi-turn study & general chatbot conversation
  const wantsMindMap = /mind\s*map/i.test(promptText);
  const asksCamera = /\b(camera|webcam|see|look|in front|holding|this page|this book|this question)\b/i.test(promptText);
  const imageBase64 = asksCamera
    ? captureFrameBase64({ centerCrop: false, maxWidth: 640, quality: 0.8 })
    : null;

  setOrbActivity("thinking");
  const reply = await askGemini({
    promptText,
    imageBase64,
    displayLabel: promptText,
    mode: "chat",
    maxTokens: wantsMindMap ? 600 : 650
  });
  setOrbActivity("idle");

  recordLastAnswer(reply, promptText);
  if (wantsMindMap && reply && !reply.startsWith("API Error")) {
    renderFloatingMindMap(promptText.slice(0, 28), reply);
  }
}

window.captureAndAnalyze = async function captureAndAnalyze(customPrompt = "Describe what is visible.") {
  if (/price/i.test(customPrompt)) {
    await window.scanObjectAndTrackPrice({ delayForHandClear: false });
    return;
  }
  await runVisionTask(customPrompt, {
    centerCrop: false,
    displayLabel: customPrompt.slice(0, 32),
    mode: "chat",
    trackPrice: false,
    maxTokens: 550,
    maxWidth: 640,
    quality: 0.8
  });
};

window.generateVisualMindMap = async function generateVisualMindMap() {
  const promptEl = document.getElementById("promptInput");
  const topic = (promptEl?.value || "").trim();
  const imageBase64 = topic
    ? null
    : captureFrameBase64({ centerCrop: false, maxWidth: 640, quality: 0.8 });

  const effectiveTopic = topic || window.appState.lastTopic || "Study Chapter";

  const promptText = topic
    ? `Create a structured study mind map for "${topic}" using short section headings ending with a colon (like "Core Concepts:") followed by concise bullet points.`
    : imageBase64
      ? 'Create a structured study mind map of the chapter page or notes shown in this image using short section headings ending with a colon (like "Main Topic:") followed by concise bullet points.'
      : `Create a structured study mind map for "${effectiveTopic}" using short section headings ending with a colon (like "Core Concepts:") followed by concise bullet points.`;

  await runVisionTask(promptText, {
    centerCrop: false,
    displayLabel: topic || (imageBase64 ? "Scanned Mind Map" : effectiveTopic),
    mode: "chat",
    trackPrice: false,
    mindMap: true,
    maxTokens: 600,
    maxWidth: 640,
    quality: 0.8
  });
};

window.openSettings = openSettings;
window.closeSettings = closeSettings;
window.saveSettings = saveSettings;
window.setOrbTheme = setOrbTheme;
window.setOrbActivity = setOrbActivity;
window.toggleGestureAutoTrigger = toggleGestureAutoTrigger;
window.setVoiceMode = function setVoiceMode(mode) {
  window.appState.voiceMode = mode || "ultra-brief";
  window.showToast(`Voice mode: ${window.appState.voiceMode}`);
};
window.toggleCamera = toggleCamera;
window.flipCamera = flipCamera;
window.openFaceModal = openFaceModal;
window.closeFaceModal = closeFaceModal;
window.saveCurrentFaceProfile = saveCurrentFaceProfile;
window.speakOut = (text) => {
  setOrbActivity("speaking");
  speakOut(text);
  setTimeout(() => setOrbActivity("idle"), 2500);
};
window.stopSpeaking = () => {
  stopSpeaking();
  setOrbActivity("idle");
};

const boot = () => {
  initOrb("orbContainer");
  renderSavedFacesList();
  setupDraggableMindMap();

  const langSelect = document.getElementById("languageSelect");
  if (langSelect) {
    langSelect.value = window.appState.language;
    langSelect.addEventListener("change", (e) => {
      window.appState.language = e.target.value;
      window.showToast(`Language set to ${e.target.value}`);
    });
  }

  const voiceSelect = document.getElementById("voiceModeSelect");
  if (voiceSelect) {
    voiceSelect.value = window.appState.voiceMode;
  }

  const formEl = document.getElementById("queryForm");
  if (formEl) {
    formEl.addEventListener("submit", async (e) => {
      e.preventDefault();
      const inputEl = document.getElementById("promptInput");
      await handlePromptSubmission(inputEl?.value || "");
    });
  }

  if (!hasAnyKey()) {
    openSettings();
    window.showToast("Add your API key to get started");
  }

  initVoiceInput((transcript) => {
    setOrbActivity("listening");
    handlePromptSubmission(transcript);
  });
};

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", boot);
} else {
  boot();
}
