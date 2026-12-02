// Copies MediaPipe wasm from node_modules and downloads the hand model so gestures work offline.
import fs from "fs";
import path from "path";

const outDir = "public/mediapipe";
fs.mkdirSync(path.join(outDir, "wasm"), { recursive: true });

const wasmSrc = "node_modules/@mediapipe/tasks-vision/wasm";
if (fs.existsSync(wasmSrc)) {
  for (const f of fs.readdirSync(wasmSrc)) {
    fs.copyFileSync(path.join(wasmSrc, f), path.join(outDir, "wasm", f));
  }
  console.log("[assets] MediaPipe wasm copied");
} else {
  console.warn("[assets] wasm folder missing - run npm install first");
}

const modelPath = path.join(outDir, "hand_landmarker.task");
if (!fs.existsSync(modelPath)) {
  try {
    const url =
      "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
    const res = await fetch(url);
    if (!res.ok) throw new Error("HTTP " + res.status);
    fs.writeFileSync(modelPath, Buffer.from(await res.arrayBuffer()));
    console.log("[assets] hand model downloaded");
  } catch (e) {
    console.warn("[assets] could not download hand model (gestures disabled, buttons still work):", e.message);
  }
}
