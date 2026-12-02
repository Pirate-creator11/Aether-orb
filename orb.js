// js/orb.js
// Three.js 3D holographic orb with theme switching, activity states, and safe fallback.

import * as THREE from "three";

const THEMES = {
  cyan: { primary: 0x22d3ee, wire: 0x67e8f9, glow: 0x0284c7 },
  emerald: { primary: 0x34d399, wire: 0x6ee7b7, glow: 0x059669 },
  amber: { primary: 0xfbbf24, wire: 0xfcd34d, glow: 0xd97706 },
  rose: { primary: 0xfb7185, wire: 0xfda4af, glow: 0xe11d48 }
};

let scene = null;
let camera = null;
let renderer = null;
let coreMesh = null;
let wireMesh = null;
let animFrameId = null;
let activityMode = "idle"; // "idle" | "listening" | "thinking" | "speaking"

export function initOrb(containerId = "orbContainer") {
  const container = document.getElementById(containerId);
  if (!container) return;

  container.innerHTML = "";
  const width = container.clientWidth || 190;
  const height = container.clientHeight || 190;

  try {
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(45, width / height, 0.1, 100);
    camera.position.z = 3.2;

    renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.appendChild(renderer.domElement);

    const ambient = new THREE.AmbientLight(0xffffff, 0.85);
    scene.add(ambient);

    const pointLight = new THREE.PointLight(0x38bdf8, 2.4, 12);
    pointLight.position.set(2, 2, 3);
    scene.add(pointLight);

    const theme = THEMES.cyan;
    const coreGeo = new THREE.IcosahedronGeometry(0.95, 3);
    const coreMat = new THREE.MeshStandardMaterial({
      color: theme.primary,
      emissive: theme.glow,
      emissiveIntensity: 0.45,
      roughness: 0.25,
      metalness: 0.3
    });
    coreMesh = new THREE.Mesh(coreGeo, coreMat);
    scene.add(coreMesh);

    const wireGeo = new THREE.IcosahedronGeometry(1.18, 1);
    const wireMat = new THREE.MeshBasicMaterial({
      color: theme.wire,
      wireframe: true,
      transparent: true,
      opacity: 0.45
    });
    wireMesh = new THREE.Mesh(wireGeo, wireMat);
    scene.add(wireMesh);

    const animate = () => {
      animFrameId = requestAnimationFrame(animate);
      const t = performance.now() * 0.001;

      const speedBoost =
        activityMode === "thinking" ? 2.4 :
        activityMode === "speaking" ? 1.8 :
        activityMode === "listening" ? 1.5 : 1.0;

      const pulseAmp =
        activityMode === "speaking" ? 0.08 :
        activityMode === "listening" ? 0.06 : 0.03;

      if (coreMesh) {
        coreMesh.rotation.y = t * 0.65 * speedBoost;
        coreMesh.rotation.x = Math.sin(t * 0.5 * speedBoost) * 0.25;
        coreMesh.scale.setScalar(1 + Math.sin(t * 2.4 * speedBoost) * pulseAmp);
        if (coreMesh.material) {
          coreMesh.material.emissiveIntensity =
            activityMode === "idle" ? 0.45 : 0.8;
        }
      }
      if (wireMesh) {
        wireMesh.rotation.y = -t * 0.35 * speedBoost;
        wireMesh.rotation.z = t * 0.2 * speedBoost;
      }
      renderer.render(scene, camera);
    };
    animate();
  } catch (_) {
    container.innerHTML =
      '<div class="w-32 h-32 rounded-full bg-cyan-500/20 border-2 border-cyan-400 animate-pulse flex items-center justify-center font-mono text-xs text-cyan-200">AETHER</div>';
  }
}

export function setOrbTheme(themeName = "cyan") {
  const theme = THEMES[themeName] || THEMES.cyan;
  if (coreMesh?.material) {
    coreMesh.material.color.setHex(theme.primary);
    coreMesh.material.emissive.setHex(theme.glow);
  }
  if (wireMesh?.material) {
    wireMesh.material.color.setHex(theme.wire);
  }
  if (window.appState) {
    window.appState.orbTheme = themeName;
  }
}

export function setOrbActivity(mode = "idle") {
  activityMode = mode || "idle";
}

export function destroyOrb() {
  if (animFrameId) {
    cancelAnimationFrame(animFrameId);
    animFrameId = null;
  }
  if (renderer?.dispose) {
    renderer.dispose();
  }
}