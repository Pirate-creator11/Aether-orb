// Voice: native Android speech recognition via Capacitor plugin (WebView has no SpeechRecognition),
// web fallback for browsers, and spoken replies via speechSynthesis.
import { Capacitor } from "@capacitor/core";
import { SpeechRecognition as NativeSR } from "@capacitor-community/speech-recognition";

let isListening = false;
let transcriptBuffer = "";
let silenceTimer = null;
let webRecognition = null;
let nativeListeners = [];

const toast = (m) => window.showToast && window.showToast(m);

function setMicUi(active) {
  const btn = document.getElementById("micButton");
  if (!btn) return;
  btn.textContent = active ? "STOP" : "MIC";
  btn.classList.toggle("bg-rose-500/25", active);
  btn.classList.toggle("border-rose-400", active);
  btn.classList.toggle("text-rose-200", active);
}

export function stopSpeaking() {
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
}

export function speakOut(text) {
  if (!text || !("speechSynthesis" in window)) return;
  const mode = window.appState?.voiceMode || "ultra-brief";
  if (mode === "mute") return;

  window.speechSynthesis.cancel();
  const cleanText = String(text).replace(/[*#_`>-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleanText) return;

  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = window.appState?.language || "en-US";
  utterance.rate = mode === "ultra-brief" ? 1.08 : 1.0;
  window.speechSynthesis.speak(utterance);
}

export function initVoiceInput(onFinalTranscript) {
  const micBtn = document.getElementById("micButton");
  const promptInput = document.getElementById("promptInput");
  if (!micBtn) return;

  const finish = async (submit) => {
    clearTimeout(silenceTimer);
    silenceTimer = null;
    if (!isListening && !submit) return;
    isListening = false;
    setMicUi(false);

    try {
      if (Capacitor.isNativePlatform()) {
        await NativeSR.stop();
        for (const l of nativeListeners) await l.remove();
        nativeListeners = [];
      } else if (webRecognition) {
        webRecognition.stop();
      }
    } catch (_) {}

    const finalText = (transcriptBuffer || promptInput?.value || "").trim();
    transcriptBuffer = "";
    if (submit && finalText && typeof onFinalTranscript === "function") onFinalTranscript(finalText);
  };

  const armSilenceTimer = () => {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(() => finish(true), 1600);
  };

  const startNative = async () => {
    const avail = await NativeSR.available();
    if (!avail.available) {
      toast("Speech recognition isn't available. Install/enable the Google app, or type instead.");
      promptInput && promptInput.focus();
      return;
    }
    let perm = await NativeSR.checkPermissions();
    if (perm.speechRecognition !== "granted") perm = await NativeSR.requestPermissions();
    if (perm.speechRecognition !== "granted") {
      toast("Microphone permission denied. Enable it in Android Settings > Apps > AETHER ORB.");
      return;
    }

    stopSpeaking();
    transcriptBuffer = "";
    isListening = true;
    setMicUi(true);
    toast("Listening... speak now");

    nativeListeners.push(
      await NativeSR.addListener("partialResults", (data) => {
        const text = data?.matches?.[0] || "";
        if (!text) return;
        transcriptBuffer = text;
        if (promptInput) promptInput.value = text;
        armSilenceTimer();
      })
    );
    nativeListeners.push(
      await NativeSR.addListener("listeningState", (data) => {
        if (data?.status === "stopped" && isListening) finish(true);
      })
    );

    armSilenceTimer(); // stop if nothing is said at all
    await NativeSR.start({
      language: window.appState?.language || "en-US",
      maxResults: 1,
      prompt: "Speak now",
      partialResults: true,
      popup: false
    });
  };

  const startWeb = () => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      toast("Speech recognition not supported here. Type your prompt instead.");
      promptInput && promptInput.focus();
      return;
    }
    stopSpeaking();
    transcriptBuffer = "";
    webRecognition = new SR();
    webRecognition.lang = window.appState?.language || "en-US";
    webRecognition.continuous = true;
    webRecognition.interimResults = true;
    webRecognition.onstart = () => {
      isListening = true;
      setMicUi(true);
      toast("Listening... speak now");
    };
    webRecognition.onresult = (event) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const piece = event.results[i][0]?.transcript || "";
        if (event.results[i].isFinal) finalChunk += `${piece} `;
        else interim += piece;
      }
      if (finalChunk.trim()) transcriptBuffer = `${transcriptBuffer} ${finalChunk}`.trim();
      if (promptInput) promptInput.value = `${transcriptBuffer} ${interim}`.trim();
      armSilenceTimer();
    };
    webRecognition.onerror = (e) => {
      isListening = false;
      setMicUi(false);
      if (e.error !== "aborted") toast(`Mic error: ${e.error}`);
    };
    webRecognition.onend = () => {
      if (isListening) finish(true);
    };
    try {
      webRecognition.start();
    } catch (err) {
      toast(`Could not start mic: ${err.message}`);
    }
  };

  micBtn.addEventListener("click", async () => {
    if (isListening) {
      finish(true);
      return;
    }
    try {
      if (Capacitor.isNativePlatform()) await startNative();
      else startWeb();
    } catch (err) {
      isListening = false;
      setMicUi(false);
      toast(`Mic error: ${err?.message || err}`);
    }
  });
}
