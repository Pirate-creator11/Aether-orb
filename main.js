import "./styles.css";
import "./js/app.js";
import { Capacitor } from "@capacitor/core";

// Installable web version (laptop + phone browser). Skipped inside the native Android app.
if (import.meta.env.PROD && "serviceWorker" in navigator && !Capacitor.isNativePlatform()) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
