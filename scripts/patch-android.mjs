// Run after `npx cap add android`: adds permissions, speech-recognition query, and launcher icons.
import fs from "fs";
import path from "path";

const manifestPath = "android/app/src/main/AndroidManifest.xml";
let m = fs.readFileSync(manifestPath, "utf8");

const perms = [
  "android.permission.INTERNET",
  "android.permission.CAMERA",
  "android.permission.RECORD_AUDIO",
  "android.permission.MODIFY_AUDIO_SETTINGS"
];
let add = "";
for (const p of perms) {
  if (!m.includes(`"${p}"`)) add += `    <uses-permission android:name="${p}" />\n`;
}
if (!m.includes("android.hardware.camera"))
  add += `    <uses-feature android:name="android.hardware.camera" android:required="false" />\n`;
if (!m.includes("android.speech.RecognitionService"))
  add += `    <queries>\n        <intent>\n            <action android:name="android.speech.RecognitionService" />\n        </intent>\n    </queries>\n`;
m = m.replace("</manifest>", add + "</manifest>");

if (!m.includes("windowSoftInputMode"))
  m = m.replace("<activity", '<activity android:windowSoftInputMode="adjustResize"');

fs.writeFileSync(manifestPath, m);

const resSrc = "android-res";
const resDst = "android/app/src/main/res";
if (fs.existsSync(resSrc)) {
  fs.rmSync(path.join(resDst, "mipmap-anydpi-v26"), { recursive: true, force: true });
  for (const d of fs.readdirSync(resSrc)) {
    const to = path.join(resDst, d);
    fs.mkdirSync(to, { recursive: true });
    for (const f of fs.readdirSync(path.join(resSrc, d))) {
      fs.copyFileSync(path.join(resSrc, d, f), path.join(to, f));
    }
  }
  console.log("[patch] icons installed");
}
console.log("[patch] manifest patched");
