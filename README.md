# AETHER ORB — Android app

Your web app wrapped as a native Android app with Capacitor. Everything (Three.js orb, MediaPipe gestures,
Tailwind) is bundled into the app, so it no longer depends on CDNs.

## What changed vs the web version
- **API keys moved out of the code.** Open **SETTINGS** in the app and paste your keys; they stay on the phone.
  (`env.js` is gone, so keys are never baked into the APK.)
- **Native voice input** (Android WebView has no browser speech recognition) via `@capacitor-community/speech-recognition`.
- **Back camera by default**; FLIP CAM switches front/back.
- Mobile layout: bottom input bar, scrollable control strip, touch-draggable mind map.
- Gesture model only loads when AUTO-GESTURE is ON (saves battery).
- Camera / mic / internet permissions and launcher icon are added automatically.

## Laptop (and phone browser) — installable web app
The same code also runs as an installable app (PWA) on Windows, Mac, Linux and Chromebook.
1. Push this folder to GitHub, then **Settings -> Pages -> Source: GitHub Actions**.
2. The **Deploy web app** workflow publishes it at `https://<you>.github.io/<repo>/`.
3. Open that link in Chrome or Edge on your laptop and click the **Install** icon in the address bar.
   It then opens in its own window, works offline after the first load, and keeps your keys on that device.
   (Camera and mic need HTTPS, which GitHub Pages provides.)
Try it locally first with `npm install && npm run dev` (localhost counts as secure).
Keys are per-device: enter them again in SETTINGS on each device.

## Option A — build the APK in the cloud (no PC needed)
1. Create a GitHub repo and upload this whole folder (keep `.github/workflows/build-apk.yml`).
2. Open the **Actions** tab -> **Build Android APK** -> **Run workflow**.
3. When it finishes, download the **AETHER-ORB-apk** artifact, unzip, install `app-debug.apk`
   (allow "install unknown apps").

## Option B — build locally (Node 20+, JDK 21, Android Studio/SDK)
```
npm install
npm run build
npx cap add android
node scripts/patch-android.mjs
npx cap sync android
cd android && ./gradlew assembleDebug
```
APK: `android/app/build/outputs/apk/debug/app-debug.apk`  (or `npm run android:open` to use Android Studio).

## Notes
- First launch asks for your Groq/Gemini key. If the API rejects a model name, change it in SETTINGS.
- Voice replies use Android's text-to-speech; Tamil/Hindi/etc. need those voices installed on the phone.
- This is a debug-signed APK, fine for personal use. For Play Store you'd need a release keystore.
