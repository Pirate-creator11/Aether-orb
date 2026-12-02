// Stores API keys & model names on-device (localStorage) and exposes them as window.AETHER_ENV.
const KEY = "AETHER_SETTINGS_V1";

const DEFAULTS = {
  provider: "groq",
  groqKey1: "",
  groqKey2: "",
  geminiKey: "",
  textModel: "openai/gpt-oss-20b",
  visionModel: "qwen/qwen3.8-27b",
  geminiModel: "gemini-3.5-flash-lite"
};

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) || "{}") || {}) };
  } catch (_) {
    return { ...DEFAULTS };
  }
}

export function applyEnv() {
  const s = loadSettings();
  window.AETHER_ENV = {
    PROVIDER: s.provider,
    GROQ_API_KEYS: [s.groqKey1, s.groqKey2].map((k) => k.trim()).filter(Boolean),
    GROQ_API_KEY: s.groqKey1.trim(),
    GROQ_TEXT_MODEL: s.textModel.trim() || DEFAULTS.textModel,
    GROQ_VISION_MODEL: s.visionModel.trim() || DEFAULTS.visionModel,
    GEMINI_API_KEY: s.geminiKey.trim(),
    GEMINI_MODEL: s.geminiModel.trim() || DEFAULTS.geminiModel
  };
  return s;
}

export function hasAnyKey() {
  const s = loadSettings();
  return s.provider === "gemini" ? !!s.geminiKey.trim() : !!(s.groqKey1.trim() || s.groqKey2.trim());
}

const $ = (id) => document.getElementById(id);

export function openSettings() {
  const s = loadSettings();
  $("setProvider").value = s.provider;
  $("setGroqKey1").value = s.groqKey1;
  $("setGroqKey2").value = s.groqKey2;
  $("setGeminiKey").value = s.geminiKey;
  $("setTextModel").value = s.textModel;
  $("setVisionModel").value = s.visionModel;
  $("setGeminiModel").value = s.geminiModel;
  $("settingsModal").classList.remove("hidden");
}

export function closeSettings() {
  $("settingsModal").classList.add("hidden");
}

export function saveSettings() {
  const s = {
    provider: $("setProvider").value,
    groqKey1: $("setGroqKey1").value,
    groqKey2: $("setGroqKey2").value,
    geminiKey: $("setGeminiKey").value,
    textModel: $("setTextModel").value,
    visionModel: $("setVisionModel").value,
    geminiModel: $("setGeminiModel").value
  };
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (_) {}
  applyEnv();
  closeSettings();
  window.showToast && window.showToast("Settings saved");
}
