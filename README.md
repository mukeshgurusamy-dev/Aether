<div align="center">

<img src="./public/logo.jpg" alt="Aethers Logo" width="110" style="border-radius: 22px;" />

# AETHERS — Living Atmospheric Weather & Spatial Soundscape

**A real-time, zero-card atmospheric window that turns global weather telemetry into physical sky optics, interactive wet-glass & frost refraction, procedural Web Audio soundscapes, and a 2.5D character reacting live to every city and hour on Earth.**

[![Live Site](https://img.shields.io/badge/Live%20Site-www.aethers.app-38bdf8?style=for-the-badge&logo=cloudflare&logoColor=white)](https://www.aethers.app/)
[![React 19](https://img.shields.io/badge/React-19-0ea5e9?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![Vite 6](https://img.shields.io/badge/Vite-6-646cff?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![WebGL2](https://img.shields.io/badge/WebGL2-Shaders-10b981?style=for-the-badge&logo=webgl&logoColor=white)](#architecture)
[![PWA Ready](https://img.shields.io/badge/PWA-Installable-f59e0b?style=for-the-badge&logo=pwa&logoColor=white)](#pwa-security--agentic-discovery)

<h3>
  <a href="https://www.aethers.app/">Live Site (www.aethers.app) &rarr;</a>
</h3>

</div>

---

## Why Aethers?

Most weather apps show static numbers inside boxed cards. **Aethers** replaces the dashboard with a **5-plane living horizon**:

- **Look up** to see the exact physical sky for any city on Earth — calculated from live solar altitude, Linke turbidity, aerosol optical depth, cloud cover, and lunar phase.
- **Drag the 24-hour Celestial Horizon Arc** to scrub seamlessly into future hours and watch the **sky, sun/moon position, temperature, rain probability, humidity, wind, audio, and 2.5D character** transform in real time.
- **Touch or wipe the screen** during rain or freezing snow to interact with WebGL2 refracting droplets and corner frost crystals.
- **Switch Atmosphere Lab presets** to experience storms, auroras, heatwaves, monsoons, or golden hour on demand.

---

## Core Features

### Global Live Weather & Future Time-Travel
- **Real-Time Global Telemetry:** Instant weather for any city via **Open-Meteo** (Forecast, Air Quality, and Geocoding APIs) plus optional GPS detection.
- **Exact IANA City Clock:** Live-ticking local time for every city (`Intl.DateTimeFormat`) with automatic relative offset (`"ahead of you"` / `"behind you"`), solar phase labeling (`Astronomical Night`, `Dawn Blue Hour`, `Golden Hour`, `High Noon`), and timezone-accurate `SunCalc` solar elevation during timeline scrubbing.
- **24-Hour Futuristic Scrubber (`CelestialHorizonArc`):** Drag the glowing Sun/Moon orb across the horizon curve to preview **future temperature, chance of rain, humidity, UV, visibility, sky radiance, and character scenes** hour by hour.
- **7-Day Topographic Outlook (`TopographicWave`):** Smooth `d3-shape` monotone spline temperature band (`curveMonotoneX`), rain probability bars, UV & wind readouts, and an instant **Wave / List** view toggle.
- **Tap-to-Explain Optical Telemetry Strip:** Plain-English explanations for **Feels Like & High/Low**, **Wind Speed & Compass Direction**, **Humidity & Dew-Point Comfort**, **UV Index**, **US AQI & PM2.5**, **Surface Pressure**, and **Visibility**.
- **Spotlight City Search (`/` or `⌘K`), 1-Tap GPS & 3 Pinned Cities:** Fast keyboard-first city search (`cmdk`) with **`Current`** GPS location tagging and **Recent Searches** history, a 1-tap GPS locate button in the header, rolling 3-city quick-switch bar with live mini-clocks across mobile/tablet/desktop, `°C / °F` toggle, and **Zen Mode (`Z` or tap)** on all screen sizes.

### 60 FPS Physical Sky, Weather & Glass Engines
- **Plane 1 — Physical Sky & Biome Horizons (`SkyBackdropLayer` + `skyPhysics.js`):**
  - Oklab-interpolated Rayleigh/Mie sky gradients driven by solar altitude and Ineichen Linke Turbidity.
  - Clamped Solar disc, Mie corona, rotating crepuscular god-rays, and cursor-parallax lens bokeh.
  - Phased Moon (`suncalc`) with earthshine, mare shading, and 22° ice-crystal halo.
  - 260-star Dravins-scintillating starfield, Milky Way dust band, and shooting stars.
  - Biome-aware parallax skylines (`coastal`, `alpine`, `desert`, `urban` with lit night windows) and Lagarde wet-ground puddle ripples.
- **Plane 2 — 17-Scene 2.5D Chroma-Keyed Character (`CharacterStage` + `ChromaKeyVideo`):**
  - Custom **WebGL2 YCbCr chroma-key shader** (explicit VAO/VBO fullscreen triangle for full mobile Adreno/Mali parity) with ping-pong dual `<video>` preloading, 4-corner backdrop sampling with decoder-flush retry, branchless skin/outfit protection, Porter-Duff decontamination, Vlahos spill suppression, and dynamic solar/lunar directional ground shadows.
  - 4-beat choreography (**Window-Break Entrance → Weather Performance Run → Skid-Stop & Wave → Loop**) mapped via a 15-priority WMO + solar-phase selector (`sunny`, `rain`, `storm`, `snow`, `fog_lantern`, `aurora`, `heatwave`, `windy_gale`, `dust_haze`, `sunshower_rainbow`, `hail_dodge`, `dawn`, `sunset`, `overcast`, `clear_night`).
- **Plane 3 — Hardware-Accelerated 2D Weather (`WeatherLayer`):**
  - Structure-of-Arrays (`Float32Array`) particle pools with zero per-frame GC allocation: rain streaks, snow crystals, hail, autumn leaves, dust haze, fog banks, Birkeland aurora curtains, Schonland/DBM branched lightning, Descartes 42° sunshower rainbow, Gladstone-Dale heatwave shimmer, and 2.5D Z-axis footstep splashes.
- **Plane 4 — Interactive WebGL2 Glass Optics (`WetGlassLayer` & `FrostGlassLayer`):**
  - Sky-gradient refracting raindrops with lightning catchlights and 6-fold corner frost crystals that respond to cursor/touch wiping.

### Procedural Spatial Web Audio (`SoundscapeEngine`)
- **Zero-KB Procedural Synthesis:** 7-stage Paul Kellet pink noise rain, Farnell dual swept-bandpass Aeolian wind driven by Ornstein-Uhlenbeck gusts, Minnaert liquid droplet plops, and 4-stage temperature-exact thunder.
- **Double-Glazed Acoustics Switch:** Smoothly sweeps a `-12 dB/oct` Butterworth lowpass filter between **Open Air (`20,000 Hz`)** and **Behind Glass (`720 Hz`)**, paired with a 4-channel fader rack and live 20 Hz FFT equalizer bars.
- **3-Surface Walking Foley:** Auto-normalized segments from `walking_pack.mp3` for `dry`, `wet`, and `snow` surfaces, synced to character runs.

---

## Architecture

Aethers coordinates all rendering and physics through a single `requestAnimationFrame` pipeline (`FrameScheduler`) and adaptive device profiling (`HardwareGovernor`), keeping React re-renders out of the 60 FPS loop via a transient `runtime` store:

```text
FrameScheduler (Single Master rAF Loop)
 ├── physics  -> Ornstein-Uhlenbeck wind gusts & lightning state
 ├── project  -> Character DOM translate3d & dynamic solar/lunar shadow
 ├── sky      -> Plane 1: Sky gradient, sun/moon, stars, biome skyline, ripples
 ├── weather  -> Plane 3: Rain, snow, aurora, lightning, rainbow, Z-axis splashes
 ├── glass    -> Plane 4: WebGL2 wet-glass droplets & corner frost wipe
 └── ui       -> Direct DOM updates (FFT equalizer, live city clocks)
```

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **UI & State** | React 19, Zustand 5, Tailwind CSS 4, `cmdk`, `lucide-react`, `d3-shape` |
| **Graphics & Shaders** | WebGL2 (GLSL ES 3.00), HTML5 2D Canvas (SoA pools), Oklab color synthesis |
| **Astronomy & Optics** | `suncalc`, Kasten-Young air mass, Ineichen Linke Turbidity, Stull wet-bulb, EPA AQI |
| **Audio** | Web Audio API (`AudioContext`, `BiquadFilterNode`, `AnalyserNode`, `AudioBufferSourceNode`) |
| **Weather & Geo APIs** | Open-Meteo (Forecast, Air Quality, Geocoding), BigDataCloud Client Reverse Geocode, Nominatim (fallback) |
| **Build, PWA & Edge** | Vite 6, Service Worker (`sw.js`), Cloudflare Pages & Web Analytics (`_headers`, `llms.txt`, `ard.json`) |

---

## Project Structure

```text
Aethers/
├── public/
│   ├── .well-known/
│   │   ├── ard.json              # Agentic Resource Discovery (ARD v0.91) manifest
│   │   └── security.txt          # Security disclosure metadata
│   ├── audio/
│   │   └── walking_pack.mp3      # 3-surface walking foley (dry / wet / snow)
│   ├── character/                # 17 chroma-keyed 2.5D character MP4 performances
│   ├── _headers                  # Cloudflare CSP, HSTS, COOP/CORP & immutable cache rules
│   ├── llms.txt                  # LLM-readable site capability summary
│   ├── manifest.webmanifest      # Installable PWA manifest
│   ├── robots.txt                # Crawler & Agentmap directives
│   └── sw.js                     # Network-first HTML + SWR static asset service worker
├── src/
│   ├── components/
│   │   ├── AtmosphereLabBar.jsx  # Instant weather & solar preset switcher
│   │   ├── CelestialHorizonArc.jsx # Draggable 24h futuristic timeline scrubber
│   │   ├── DepthHero.jsx         # Sculptural temp hero & live ticking IANA clock
│   │   ├── InstallPromptToast.jsx # Glassmorphic PWA install notification with live progress bar
│   │   ├── NowcastLogo.jsx       # Optimized WebP brand mark
│   │   ├── OpticalTelemetryStrip.jsx # Tap-to-explain atmospheric telemetry bar
│   │   ├── SoundFaderRack.jsx    # Master/Rain/Wind/Thunder mixer + Behind Glass filter
│   │   ├── SpotlightSearch.jsx   # '/' & Cmd+K global search, Current GPS tag, Recents & 3-city pins
│   │   ├── TopOpticalBar.jsx     # Borderless top bar, 1-tap GPS, pinned cities, Zen & FFT equalizer
│   │   └── TopographicWave.jsx   # 7-day spline outlook (Wave / List toggle)
│   ├── engine/
│   │   ├── atmosphere/           # SkyBackdropLayer, skyPhysics, WeatherLayer, WetGlass, FrostGlass
│   │   ├── audio/                # Procedural SoundscapeEngine
│   │   ├── character/            # CharacterStage & WebGL2 ChromaKeyVideo compositor
│   │   ├── core/                 # FrameScheduler & HardwareGovernor
│   │   └── physics/              # Curl noise & Ornstein-Uhlenbeck wind gusts
│   ├── services/
│   │   ├── weatherApi.js         # Open-Meteo Forecast/AQI/Geocoding, 3-tier GPS reverse geocode & 5m LRU cache
│   │   └── wmoCodes.js           # 15-priority WMO + solar phase scene resolver & presets
│   ├── store/
│   │   └── useNowcastStore.js    # Zustand state + zero-rerender mutable runtime object
│   ├── utils/                    # Color/Oklab, APCA scrims, meteorological insights, time, units
│   ├── App.jsx
│   ├── index.css
│   └── main.jsx
├── index.html                    # OGP, Twitter Cards, JSON-LD & strict-CSP font loader
├── package.json
└── vite.config.js
```

---

## PWA, Security & Agentic Discovery

- **Zero-Backend Edge Architecture:** 100% static Cloudflare Edge delivery + direct per-device API calls with 10s `AbortController` timeouts, 5-minute LRU caching, and a 3-tier GPS reverse-geocoding pipeline (local proximity cache → BigDataCloud → Nominatim fallback).
- **Installable PWA:** Offline app-shell caching via [`public/sw.js`](public/sw.js), glassmorphic install prompt with live progress bar, and maskable icons (`icon-192.png`, `icon-512.png`), while keeping `/character/*.mp4` byte-range streaming unintercepted.
- **Hardened Security Headers (`public/_headers`):** Strict `Content-Security-Policy` (no `unsafe-inline` scripts), `Strict-Transport-Security` (2-year preload), `X-Frame-Options: DENY`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy`, and immutable 1-year caching for hashed assets/media.
- **Agentic Browsing Ready:** Exposes [`/llms.txt`](public/llms.txt), [`/.well-known/ard.json`](public/.well-known/ard.json), and `Agentmap` in [`robots.txt`](public/robots.txt).

---

## Run Locally

```bash
# 1. Clone the repository
git clone https://github.com/mukeshgurusamy-dev/Aethers.git
cd Aethers

# 2. Install dependencies
npm install

# 3. Start the development server (http://localhost:5173)
npm run dev

# 4. Build for production & preview locally
npm run build
npm run preview
```

---

## Author

**Mukesh Gurusamy**  
GitHub: [@mukeshgurusamy-dev](https://github.com/mukeshgurusamy-dev)

---

<div align="center">
  If you find <strong>Aethers</strong> inspiring, consider giving the repository a star.
</div>
