// js/vision.js
// Safe auto-gesture gate (OFF by default), strict palm/hand filtering, 10-frame consensus & 1.4s hold.

import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

const FACES_STORAGE_KEY = "AETHER_SAVED_FACES_V1";

let mediaStream = null;
let facingMode = "environment"; // back camera by default on phones
let isMirrored = true;
let autoGestureEnabled = false; // OFF by default so passing hands never trigger accidental scans
let handLandmarker = null;
let visionLoopId = null;
let lastVideoTime = -1;

let holdStartMs = 0;
let activeHoldGesture = "NONE";
let candidateGesture = "NONE";
let candidateStreak = 0;
let lastGestureTriggerMs = 0;

function setStatus(text) {
  const el = document.getElementById("sensorStatusText");
  if (el) el.textContent = text;
}

function applyMirrorTransform() {
  const video = document.getElementById("webcamVideo");
  const canvas = document.getElementById("overlayCanvas");
  const shouldMirror = isMirrored && facingMode === "user";

  if (video) {
    video.classList.toggle("scale-x-[-1]", shouldMirror);
  }
  if (canvas) {
    canvas.classList.toggle("scale-x-[-1]", shouldMirror);
  }
}

function updateGestureBar(label, progressRatio) {
  const labelEl = document.getElementById("gestureStatusLabel");
  const pctEl = document.getElementById("gestureHoldPercent");
  const barEl = document.getElementById("gestureProgressBar");
  const clamped = Math.max(0, Math.min(1, progressRatio || 0));
  const pct = Math.round(clamped * 100);

  if (labelEl && label) labelEl.textContent = label;
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (barEl) barEl.style.width = `${pct}%`;
}

export function toggleGestureAutoTrigger() {
  autoGestureEnabled = !autoGestureEnabled;
  resetHoldState();
  if (autoGestureEnabled) {
    window.showToast && window.showToast("Loading gesture model...");
    initHandLandmarkerIfNeeded();
  }

  const btn = document.getElementById("gestureAutoToggleBtn");
  if (btn) {
    btn.textContent = autoGestureEnabled ? "AUTO-GESTURE: ON" : "AUTO-GESTURE: OFF";
    btn.classList.toggle("bg-cyan-500/25", autoGestureEnabled);
    btn.classList.toggle("border-cyan-400", autoGestureEnabled);
    btn.classList.toggle("text-cyan-200", autoGestureEnabled);
  }

  updateGestureBar(
    autoGestureEnabled
      ? "AUTO-GESTURE ON: HOLD 1.4s TO TRIGGER"
      : "SAFE MODE: USE BUTTONS OR ENABLE AUTO-GESTURE",
    0
  );
  window.showToast &&
    window.showToast(
      autoGestureEnabled
        ? "Auto-gesture enabled (hold steady 1.4s)"
        : "Safe mode: Auto-gesture OFF (use buttons)"
    );
}

export function getSavedFaces() {
  try {
    const raw = localStorage.getItem(FACES_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

function saveFacesList(list) {
  try {
    localStorage.setItem(FACES_STORAGE_KEY, JSON.stringify(list));
  } catch (_) {}
}

export function renderSavedFacesList() {
  const listEl = document.getElementById("savedFacesList");
  if (!listEl) return;

  const faces = getSavedFaces();
  if (!faces.length) {
    listEl.innerHTML = '<span class="text-slate-400">No face profiles saved yet.</span>';
    return;
  }

  listEl.innerHTML = "";
  for (const face of faces) {
    const chip = document.createElement("span");
    chip.className = "px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200";
    chip.textContent = face.name;
    listEl.appendChild(chip);
  }
}

export function openFaceModal() {
  renderSavedFacesList();
  const modal = document.getElementById("faceModal");
  if (modal) modal.classList.remove("hidden");
}

export function closeFaceModal() {
  const modal = document.getElementById("faceModal");
  if (modal) modal.classList.add("hidden");
}

export function saveCurrentFaceProfile() {
  const input = document.getElementById("faceNameInput");
  const name = (input?.value || "").trim();
  if (!name) {
    window.showToast && window.showToast("Enter a person's name first.");
    return;
  }

  const snapshot = captureFrameBase64({ maxWidth: 240, quality: 0.6 });
  const faces = getSavedFaces();
  faces.unshift({
    id: String(Date.now()),
    name,
    capturedAt: new Date().toISOString(),
    snapshot: snapshot || null
  });
  saveFacesList(faces.slice(0, 20));

  if (input) input.value = "";
  renderSavedFacesList();
  window.showToast && window.showToast(`Saved face profile for ${name}`);
}

async function initHandLandmarkerIfNeeded() {
  if (handLandmarker) return handLandmarker;
  try {
    const vision = await FilesetResolver.forVisionTasks("./mediapipe/wasm");
    const make = (delegate) =>
      HandLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: "./mediapipe/hand_landmarker.task", delegate },
        runningMode: "VIDEO",
        numHands: 1,
        minHandDetectionConfidence: 0.72,
        minHandPresenceConfidence: 0.72,
        minTrackingConfidence: 0.72
      });
    try {
      handLandmarker = await make("GPU");
    } catch (_) {
      handLandmarker = await make("CPU");
    }
  } catch (_) {
    handLandmarker = null;
    window.showToast && window.showToast("Gesture model unavailable - use the buttons instead.");
  }
  return handLandmarker;
}

function drawLandmarks(landmarks, canvas) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  if (!landmarks || !landmarks.length) return;
  const hand = landmarks[0];
  ctx.fillStyle = "#22d3ee";
  for (const pt of hand) {
    const x = pt.x * canvas.width;
    const y = pt.y * canvas.height;
    ctx.beginPath();
    ctx.arc(x, y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

function dist2D(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function isPlausibleHand(landmarks) {
  if (!landmarks || landmarks.length < 21) return false;

  let minX = 1, maxX = 0, minY = 1, maxY = 0;
  for (const pt of landmarks) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }

  const span = Math.hypot(maxX - minX, maxY - minY);
  if (span < 0.16) return false;

  const palmSize = dist2D(landmarks[0], landmarks[9]);
  if (palmSize < 0.06) return false;

  return true;
}

function isFingerExtended(landmarks, tipIdx, pipIdx) {
  const wrist = landmarks[0];
  const tipToWrist = dist2D(landmarks[tipIdx], wrist);
  const pipToWrist = dist2D(landmarks[pipIdx], wrist);
  return landmarks[tipIdx].y < landmarks[pipIdx].y - 0.02 && tipToWrist > pipToWrist * 1.12;
}

function detectSmartGesture(landmarks) {
  if (!isPlausibleHand(landmarks)) return "INVALID";

  const indexUp = isFingerExtended(landmarks, 8, 6);
  const middleUp = isFingerExtended(landmarks, 12, 10);
  const ringUp = isFingerExtended(landmarks, 16, 14);
  const pinkyUp = isFingerExtended(landmarks, 20, 18);

  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const palmWidth = Math.max(0.04, dist2D(indexMcp, pinkyMcp));

  const thumbExtendedOut =
    thumbTip.y < thumbIp.y - 0.025 && dist2D(thumbTip, indexMcp) > palmWidth * 0.6;

  // Require all 4 fingers + thumb clearly extended for OPEN_PALM (never default on brief partial hands)
  if (indexUp && middleUp && ringUp && pinkyUp && thumbExtendedOut) return "OPEN_PALM";
  if (indexUp && middleUp && !ringUp && !pinkyUp && !thumbExtendedOut) return "VICTORY";
  if (indexUp && !middleUp && !ringUp && !pinkyUp && !thumbExtendedOut) return "POINT";
  if (!indexUp && !middleUp && !ringUp && !pinkyUp && thumbExtendedOut && thumbTip.y < landmarks[9].y) {
    return "THUMBS_UP";
  }
  if (!indexUp && !middleUp && !ringUp && !pinkyUp && !thumbExtendedOut) return "FIST";

  return "NEUTRAL_HAND";
}

function resetHoldState() {
  activeHoldGesture = "NONE";
  holdStartMs = 0;
  candidateGesture = "NONE";
  candidateStreak = 0;
}

function triggerGestureAction(gesture) {
  if (gesture === "OPEN_PALM" && typeof window.scanObjectAndTrackPrice === "function") {
    window.scanObjectAndTrackPrice({ delayForHandClear: true });
  } else if (gesture === "VICTORY" && typeof window.identifyMainObject === "function") {
    window.identifyMainObject({ delayForHandClear: true });
  } else if (gesture === "POINT" && typeof window.captureAndAnalyze === "function") {
    window.captureAndAnalyze("Read and extract all visible text, labels, or notes concisely.");
  } else if (gesture === "FIST" && typeof window.stopSpeaking === "function") {
    window.stopSpeaking();
    window.showToast && window.showToast("Speech stopped (Fist)");
  } else if (gesture === "THUMBS_UP" && typeof window.repeatLastAnswer === "function") {
    window.repeatLastAnswer();
  }
}

function startVisionLoop() {
  const video = document.getElementById("webcamVideo");
  const canvas = document.getElementById("overlayCanvas");
  if (!video || !canvas) return;

  if (visionLoopId) {
    cancelAnimationFrame(visionLoopId);
    visionLoopId = null;
  }

  const loop = async () => {
    visionLoopId = requestAnimationFrame(loop);
    if (video.readyState < 2) return;

    if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
    }

    if (!autoGestureEnabled) {
      if (canvas.dataset.dirty) {
        canvas.getContext("2d")?.clearRect(0, 0, canvas.width, canvas.height);
        delete canvas.dataset.dirty;
      }
      return;
    }
    if (!handLandmarker || video.currentTime === lastVideoTime) return;
    lastVideoTime = video.currentTime;

    try {
      const result = handLandmarker.detectForVideo(video, performance.now());
      const landmarksList = result?.landmarks || [];
      const validHands = landmarksList.filter((lm) => isPlausibleHand(lm));
      drawLandmarks(validHands, canvas);
      canvas.dataset.dirty = "1";

      if (!autoGestureEnabled) {
        resetHoldState();
        updateGestureBar("SAFE MODE: USE BUTTONS OR ENABLE AUTO-GESTURE", 0);
        return;
      }

      if (validHands.length > 0) {
        const gesture = detectSmartGesture(validHands[0]);
        const actionable = ["OPEN_PALM", "VICTORY", "POINT", "FIST", "THUMBS_UP"].includes(gesture);

        if (actionable) {
          if (candidateGesture === gesture) {
            candidateStreak += 1;
          } else {
            candidateGesture = gesture;
            candidateStreak = 1;
          }

          if (candidateStreak >= 10) {
            if (activeHoldGesture !== gesture) {
              activeHoldGesture = gesture;
              holdStartMs = performance.now();
            }
            const progress = (performance.now() - holdStartMs) / 1400;
            updateGestureBar(`HOLDING ${gesture.replace("_", " ")}...`, progress);

            if (progress >= 1 && performance.now() - lastGestureTriggerMs > 3500) {
              lastGestureTriggerMs = performance.now();
              resetHoldState();
              updateGestureBar(`TRIGGERED: ${gesture.replace("_", " ")}`, 1);
              triggerGestureAction(gesture);
            }
          }
        } else {
          resetHoldState();
          updateGestureBar("AUTO-GESTURE ON: HOLD STEADY 1.4s", 0);
        }
      } else {
        resetHoldState();
        updateGestureBar("AUTO-GESTURE ON: WAITING FOR HAND", 0);
      }
    } catch (_) {}
  };

  loop();
}

export async function startCamera() {
  const video = document.getElementById("webcamVideo");
  const overlay = document.getElementById("orbLauncherOverlay");
  const toggleBtn = document.getElementById("cameraToggleBtn");

  try {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
    }

    mediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false
    });

    if (video) {
      video.srcObject = mediaStream;
      video.classList.remove("hidden");
      applyMirrorTransform();
      await video.play();
    }
    if (overlay) overlay.classList.add("hidden");
    if (toggleBtn) toggleBtn.textContent = "STOP CAM";
    setStatus(`CAMERA ACTIVE (${isMirrored && facingMode === "user" ? "MIRROR" : "NORMAL"})`);

    if (autoGestureEnabled) initHandLandmarkerIfNeeded();
    startVisionLoop();
    return true;
  } catch (err) {
    setStatus("CAMERA UNAVAILABLE");
    window.showToast && window.showToast(`Camera error: ${err.message || "Permission denied"}`);
    return false;
  }
}

export function stopCamera() {
  if (visionLoopId) {
    cancelAnimationFrame(visionLoopId);
    visionLoopId = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }

  resetHoldState();

  const video = document.getElementById("webcamVideo");
  const canvas = document.getElementById("overlayCanvas");
  const overlay = document.getElementById("orbLauncherOverlay");
  const toggleBtn = document.getElementById("cameraToggleBtn");

  if (video) {
    video.pause();
    video.srcObject = null;
    video.classList.add("hidden", "scale-x-[-1]");
  }
  if (canvas) {
    canvas.classList.remove("scale-x-[-1]");
    const ctx = canvas.getContext("2d");
    if (ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  if (overlay) overlay.classList.remove("hidden");
  if (toggleBtn) toggleBtn.textContent = "START CAM";
  updateGestureBar(
    autoGestureEnabled
      ? "AUTO-GESTURE ON: HOLD 1.4s TO TRIGGER"
      : "SAFE MODE: USE BUTTONS OR ENABLE AUTO-GESTURE",
    0
  );
  setStatus("STANDBY - TAP ORB OR CAMERA");
}

export async function toggleCamera() {
  if (mediaStream) {
    stopCamera();
  } else {
    await startCamera();
  }
}

export async function flipCamera() {
  facingMode = facingMode === "user" ? "environment" : "user";
  applyMirrorTransform();
  window.showToast &&
    window.showToast(facingMode === "user" ? "Front camera" : "Back camera");
  if (mediaStream) await startCamera();
}

export function captureFrameBase64({ centerCrop = false, maxWidth = 640, quality = 0.8 } = {}) {
  const video = document.getElementById("webcamVideo");
  if (!video || video.classList.contains("hidden") || video.readyState < 2) {
    return null;
  }

  const srcW = video.videoWidth || 640;
  const srcH = video.videoHeight || 480;

  const cropRatio = centerCrop ? 0.68 : 1;
  const cropW = Math.round(srcW * cropRatio);
  const cropH = Math.round(srcH * cropRatio);
  const sx = Math.round((srcW - cropW) / 2);
  const sy = Math.round((srcH - cropH) / 2);

  const scale = cropW > maxWidth ? maxWidth / cropW : 1;

  const tempCanvas = document.createElement("canvas");
  tempCanvas.width = Math.round(cropW * scale);
  tempCanvas.height = Math.round(cropH * scale);
  const ctx = tempCanvas.getContext("2d");
  if (!ctx) return null;

  ctx.drawImage(video, sx, sy, cropW, cropH, 0, 0, tempCanvas.width, tempCanvas.height);
  return tempCanvas.toDataURL("image/jpeg", quality);
}