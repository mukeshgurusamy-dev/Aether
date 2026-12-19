import {
  damp,
  minimumJerk,
  noise1D,
  shortestAngleDeltaDeg,
  stepCriticalSpring,
} from '../physics/noiseAndWind.js';
import { runtime } from '../../store/useNowcastStore.js';

/**
 * Unified 8-State CameraDirector for MapLibre GL JS v6.22+.
 * Handles:
 *   - Adaptive Hor+ vertical FOV (44-50° desktop, 60-62° mobile portrait)
 *   - Rule-of-Thirds sky horizon framing (pitch 76-78°, padding.top 10%)
 *   - Eiserloh Trauma² 3-channel Perlin camera shake
 *   - Beat 3->4 exact MapLibre Hitchcock Dolly-Zoom (fovV 44° -> 40° at fixed zoom)
 *   - Beat 4->5 1.4s Minimum-Jerk Quintic continuous single-shot dive
 *   - Beat 5 atomic calculateCameraOptionsFromCameraLngLatAltRotation chase cam
 *   - Van Wijk & Nuij city flights + apex pitch-down (>= 150 km)
 *   - 24h Celestial Scrub Tripod Lock & Zen Mode autonomous orbit
 */

export function computeAdaptiveFov(width, height, baseHorizontalMinDeg = 34, streetMode = false) {
  const ar = Math.max(0.35, width / Math.max(1, height));
  const minH = streetMode ? 38 : baseHorizontalMinDeg;
  const halfHRad = (minH * 0.5 * Math.PI) / 180;
  const computedV = (2 * Math.atan(Math.tan(halfHRad) / ar) * 180) / Math.PI;
  if (ar < 0.85) {
    // Portrait mobile: widen cleanly so streets & flanking buildings feel expansive
    return Math.max(streetMode ? 58 : 54, Math.min(64, computedV));
  }
  return Math.max(streetMode ? 52 : 44, Math.min(streetMode ? 56 : 50, computedV));
}

export function haversineKm(lat1, lng1, lat2, lng2) {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, a)));
}

export class CameraDirector {
  constructor() {
    this.map = null;
    this.mode = 'beat1_arrival';
    this.currentFov = 45;
    this.bearing = -18;
    this.userDraggingUntil = 0;
    this.flyingUntil = 0;

    // Beat 3->4 Hitchcock Dolly-Zoom state
    this.dollyProgress = 0;

    // Beat 4->5 Minimum-Jerk Quintic swoop state
    this.swoopActive = false;
    this.swoopElapsed = 0;
    this.swoopDuration = 1.4;
    this.swoopStart = null;
    this.swoopTarget = null;
    this.onSwoopComplete = null;

    // Beat 5 critically damped springs (zero overshoot)
    this.springCamX = { value: 0, velocity: 0 };
    this.springCamY = { value: 0, velocity: 0 };
    this.springAlt = { value: 8.5, velocity: 0 };
    this.springYaw = { value: 0, velocity: 0 };
    this.smoothedRoll = 0;
    this.lastYaw = 0;
    this.springArmScale = 1.0;

    // Track last applied values to avoid redundant move events
    this.lastAppliedFov = -1;
  }

  attach(map) {
    this.map = map;
    const el = map.getContainer();
    this.currentFov = computeAdaptiveFov(el.clientWidth, el.clientHeight);
    try {
      map.setVerticalFieldOfView(this.currentFov);
      this.lastAppliedFov = this.currentFov;
    } catch {
      // safe guard
    }
    this.bearing = map.getBearing();

    const markDrag = () => {
      this.userDraggingUntil = performance.now() + 3000;
    };
    map.on('dragstart', markDrag);
    map.on('rotatestart', markDrag);
    map.on('pitchstart', markDrag);
  }

  addTrauma(impulse) {
    if (runtime.reducedMotion) return;
    runtime.trauma = Math.min(1, runtime.trauma + impulse);
  }

  setMode(mode) {
    const prevMode = this.mode;
    this.mode = mode;
    runtime.cameraMode = mode;
    if (mode === 'beat3_cta') {
      this.dollyProgress = 0;
    }
    if (!this.map) return;

    const h = this.map.getContainer().clientHeight || window.innerHeight;
    const padTop = mode === 'zen' ? 0 : Math.round(h * 0.1);

    // Smoothly lift camera back to aerial 3D city overview when exiting Beat 5 street gameplay
    if ((prevMode === 'beat5_game' || prevMode === 'swoop_to_street') && mode !== 'beat5_game' && mode !== 'swoop_to_street') {
      this.swoopActive = false;
      const baseFov = computeAdaptiveFov(this.map.getContainer().clientWidth, h);
      this.setFovSafe(baseFov);
      this.flyingUntil = performance.now() + 1100;
      this.map.easeTo({
        center: [runtime.playerLng || this.map.getCenter().lng, runtime.playerLat || this.map.getCenter().lat],
        zoom: 16.2,
        pitch: 76.5,
        bearing: -16,
        roll: 0,
        padding: { top: padTop, bottom: 0, left: 0, right: 0 },
        duration: runtime.reducedMotion ? 350 : 950,
        essential: true,
      });
      this.bearing = -16;
      return;
    }

    if (mode !== 'beat5_game' && performance.now() > this.flyingUntil) {
      this.map.setPadding({ top: padTop, bottom: 0, left: 0, right: 0 });
    }
  }

  flyToCity(city) {
    if (!this.map) return;
    const cur = this.map.getCenter();
    const distKm = haversineKm(cur.lat, cur.lng, city.latitude, city.longitude);
    const el = this.map.getContainer();
    const baseFov = computeAdaptiveFov(el.clientWidth, el.clientHeight);

    this.setFovSafe(baseFov);
    const padTop = Math.round((el.clientHeight || window.innerHeight) * 0.1);

    if (runtime.reducedMotion) {
      this.map.easeTo({
        center: [city.longitude, city.latitude],
        zoom: 16.0,
        pitch: 76,
        bearing: -16,
        padding: { top: padTop, bottom: 0, left: 0, right: 0 },
        duration: 400,
        essential: true,
      });
      this.bearing = -16;
      return;
    }

    if (distKm >= 150) {
      // Intercontinental van Wijk & Nuij curve with apex pitch-down (no tile stall)
      const apexZoom = distKm > 3000 ? 3.5 : distKm > 800 ? 5.2 : 7.5;
      this.flyingUntil = performance.now() + 2600;
      this.map.once('moveend', () => {
        this.flyingUntil = 0;
      });
      this.map.flyTo({
        center: [city.longitude, city.latitude],
        zoom: 16.1,
        pitch: 76,
        bearing: -14,
        minZoom: apexZoom,
        curve: 1.4,
        duration: 2400,
        padding: { top: padTop, bottom: 0, left: 0, right: 0 },
        essential: true,
      });
    } else {
      const dur = Math.max(900, Math.min(1900, distKm * 18));
      this.flyingUntil = performance.now() + dur + 150;
      this.map.once('moveend', () => {
        this.flyingUntil = 0;
      });
      this.map.flyTo({
        center: [city.longitude, city.latitude],
        zoom: 16.1,
        pitch: 76,
        bearing: -14,
        curve: 1.35,
        duration: dur,
        padding: { top: padTop, bottom: 0, left: 0, right: 0 },
        essential: true,
      });
    }
    this.bearing = -14;
  }

  startStreetSwoop(targetLng, targetLat, headingDeg, onComplete) {
    if (!this.map) return;
    const camCenter = this.map.getCenter();
    const el = this.map.getContainer();
    const streetFov = computeAdaptiveFov(el.clientWidth, el.clientHeight, 34, true);

    this.swoopStart = {
      lng: camCenter.lng,
      lat: camCenter.lat,
      zoom: this.map.getZoom(),
      pitch: this.map.getPitch(),
      bearing: this.map.getBearing(),
      fov: this.lastAppliedFov > 0 ? this.lastAppliedFov : streetFov,
    };

    const cRad = (headingDeg * Math.PI) / 180;
    const armMax = 12.0;
    const camAlt = 3.6;
    const streetPitch = 83.2;
    const cosLat = Math.max(0.15, Math.cos((targetLat * Math.PI) / 180));
    const camLng = targetLng - (Math.sin(cRad) * armMax) / (111320 * cosLat);
    const camLat = targetLat - (Math.cos(cRad) * armMax) / 111320;

    let swoopCenterLng = targetLng;
    let swoopCenterLat = targetLat;
    let swoopZoom = 19.3;
    try {
      if (typeof this.map.calculateCameraOptionsFromCameraLngLatAltRotation === 'function') {
        const exact = this.map.calculateCameraOptionsFromCameraLngLatAltRotation(
          [camLng, camLat],
          camAlt,
          headingDeg,
          streetPitch,
          0
        );
        if (exact?.center) {
          swoopCenterLng = exact.center.lng;
          swoopCenterLat = exact.center.lat;
        }
        if (typeof exact?.zoom === 'number') {
          swoopZoom = exact.zoom;
        }
      }
    } catch {
      // fallback to defaults
    }

    this.swoopTarget = {
      lng: swoopCenterLng,
      lat: swoopCenterLat,
      zoom: swoopZoom,
      pitch: streetPitch,
      bearing: headingDeg,
      fov: streetFov,
    };

    this.swoopElapsed = 0;
    this.swoopDuration = runtime.reducedMotion ? 0.35 : 0.95;
    this.swoopActive = true;
    this.onSwoopComplete = onComplete;
    this.mode = 'swoop_to_street';
    runtime.cameraMode = 'swoop_to_street';
    this.springYaw.value = headingDeg;
    this.springYaw.velocity = 0;
    this.lastYaw = headingDeg;
    this.springArmScale = 1.0;
  }

  setFovSafe(fov) {
    if (!this.map) return;
    const clamped = Math.max(36, Math.min(64, fov));
    if (Math.abs(clamped - this.lastAppliedFov) > 0.02) {
      try {
        this.map.setVerticalFieldOfView(clamped);
        this.lastAppliedFov = clamped;
      } catch {
        // ignore if style not ready
      }
    }
  }

  /** Called every frame by FrameScheduler during 'camera' phase */
  update(dt, timeSec, { isScrubbing = false } = {}) {
    if (!this.map || !runtime.isMapReady) return;

    // Decay Trauma² shake smoothly (-1.6/s)
    if (runtime.trauma > 0) {
      runtime.trauma = Math.max(0, runtime.trauma - 1.6 * dt);
    }
    const shakeAmt = runtime.reducedMotion ? 0 : runtime.trauma * runtime.trauma;
    const yawShake = shakeAmt * 1.0 * noise1D(timeSec * 29.0);
    const pitchShake = shakeAmt * 1.2 * noise1D(timeSec * 33.7 + 17.3);
    const rollShake = shakeAmt * 2.5 * noise1D(timeSec * 27.1 + 41.9);

    const el = this.map.getContainer();
    const baseFov = computeAdaptiveFov(el.clientWidth, el.clientHeight);
    const userControlling =
      performance.now() < this.userDraggingUntil ||
      performance.now() < this.flyingUntil ||
      this.map.isMoving();

    // 1. Beat 4 -> Beat 5 Minimum-Jerk Quintic single-shot dive
    if (this.swoopActive && this.swoopStart && this.swoopTarget) {
      this.swoopElapsed += dt;
      const tau = Math.min(1, this.swoopElapsed / this.swoopDuration);
      const s = minimumJerk(tau);

      const lng = this.swoopStart.lng + (this.swoopTarget.lng - this.swoopStart.lng) * s;
      const lat = this.swoopStart.lat + (this.swoopTarget.lat - this.swoopStart.lat) * s;
      const zoom = this.swoopStart.zoom + (this.swoopTarget.zoom - this.swoopStart.zoom) * s;
      const pitch = this.swoopStart.pitch + (this.swoopTarget.pitch - this.swoopStart.pitch) * s;
      const dYaw = shortestAngleDeltaDeg(this.swoopStart.bearing, this.swoopTarget.bearing);
      const bearing = this.swoopStart.bearing + dYaw * s;
      const fov = this.swoopStart.fov + (this.swoopTarget.fov - this.swoopStart.fov) * s;

      this.setFovSafe(fov);
      this.map.jumpTo({
        center: [lng, lat],
        zoom,
        pitch,
        bearing,
        padding: { top: Math.round(el.clientHeight * 0.08 * (1 - s)), bottom: 0, left: 0, right: 0 },
      });

      if (tau >= 1) {
        this.swoopActive = false;
        this.mode = 'beat5_game';
        runtime.cameraMode = 'beat5_game';
        this.bearing = this.swoopTarget.bearing;
        this.onSwoopComplete?.();
      }
      return;
    }

    // Beat 5 chase camera is driven directly by StreetGameEngine inside physics->camera order
    if (this.mode === 'beat5_game') {
      return;
    }

    // Tripod Lock during 24h Celestial Arc scrubbing
    if (isScrubbing) {
      return;
    }

    if (userControlling && !this.swoopActive) {
      this.bearing = this.map.getBearing();
      return;
    }

    // Gentle non-gameplay modes
    if (this.mode === 'zen') {
      if (!runtime.reducedMotion) {
        this.bearing = (this.bearing + 2.2 * dt) % 360;
        const pitch = 74 + Math.sin(timeSec * 0.08) * 3.0;
        this.setFovSafe(baseFov);
        this.map.jumpTo({
          bearing: this.bearing + yawShake,
          pitch: Math.max(66, Math.min(82, pitch + pitchShake)),
          roll: rollShake,
        });
      }
      return;
    }

    if (this.mode === 'beat3_cta' || this.mode === 'beat4_cta') {
      // Exact MapLibre Hitchcock Dolly-Zoom: narrow fovV 44 -> 40° at fixed zoom!
      this.dollyProgress = Math.min(1, this.dollyProgress + dt * 0.9);
      const dollyEase = minimumJerk(this.dollyProgress);
      const targetFov = el.clientWidth < 768 ? baseFov - 2.0 * dollyEase : Math.max(40, baseFov - 4.0 * dollyEase);
      this.setFovSafe(targetFov);
      const pitchTarget = 77 + dollyEase * 1.0;
      if (!runtime.reducedMotion || shakeAmt > 0) {
        this.map.jumpTo({
          bearing: this.bearing + yawShake,
          pitch: Math.min(82, pitchTarget + pitchShake),
          roll: rollShake,
        });
      }
      return;
    }

    // Beat 1 / Beat 2 Living Horizon drone orbit + gentle Perlin breathing
    if (!runtime.reducedMotion) {
      this.bearing = (this.bearing + 1.15 * dt) % 360;
      const breath = 0.18 * noise1D(timeSec * 0.25);
      this.setFovSafe(baseFov);
      this.map.jumpTo({
        bearing: this.bearing + yawShake,
        pitch: Math.max(68, Math.min(82, 76.5 + breath + pitchShake)),
        roll: rollShake,
      });
    } else if (shakeAmt > 0) {
      this.map.jumpTo({
        bearing: this.bearing,
        pitch: 76.5,
        roll: 0,
      });
    }
  }

  /**
   * Atomic 60 FPS Beat 5 3rd-person chase camera using MapLibre v6.22+
   * calculateCameraOptionsFromCameraLngLatAltRotation (includes roll, single jumpTo).
   */
  applyChaseCamera({
    camLng,
    camLat,
    camAlt,
    targetBearing,
    targetPitch,
    speedRatio,
    yawRateDegSec,
    dt,
    timeSec,
  }) {
    if (!this.map) return;

    const el = this.map.getContainer();
    const baseFov = computeAdaptiveFov(el.clientWidth, el.clientHeight, 34, true);
    const fovKick = runtime.reducedMotion ? 0 : 4.5 * Math.max(0, Math.min(1, speedRatio));
    this.setFovSafe(baseFov + fovKick);

    // Critically damped yaw smoothing (shortest arc)
    const yawDelta = shortestAngleDeltaDeg(this.springYaw.value, targetBearing);
    stepCriticalSpring(this.springYaw, this.springYaw.value + yawDelta, 0.22, dt);

    // Vestibular-safe turn banking roll (±3.5° hard cap)
    const targetRoll = runtime.reducedMotion ? 0 : Math.max(-3.5, Math.min(3.5, -0.06 * yawRateDegSec));
    this.smoothedRoll = damp(this.smoothedRoll, targetRoll, 8.0, dt);

    // Trauma² Perlin shake
    const shakeAmt = runtime.reducedMotion ? 0 : runtime.trauma * runtime.trauma;
    const yawShake = shakeAmt * 1.0 * noise1D(timeSec * 29.0);
    const pitchShake = shakeAmt * 1.2 * noise1D(timeSec * 33.7 + 17.3);
    const rollShake = shakeAmt * 2.5 * noise1D(timeSec * 27.1 + 41.9);

    const safePitch = Math.max(45, Math.min(84.5, targetPitch + pitchShake));
    const safeRoll = Math.max(-5, Math.min(5, this.smoothedRoll + rollShake));

    try {
      if (typeof this.map.calculateCameraOptionsFromCameraLngLatAltRotation === 'function') {
        const opts = this.map.calculateCameraOptionsFromCameraLngLatAltRotation(
          [camLng, camLat],
          camAlt,
          this.springYaw.value + yawShake,
          safePitch,
          safeRoll
        );
        this.map.jumpTo(opts);
      } else {
        this.map.jumpTo({
          center: [camLng, camLat],
          bearing: this.springYaw.value + yawShake,
          pitch: safePitch,
          roll: safeRoll,
        });
      }
    } catch {
      this.map.jumpTo({
        center: [camLng, camLat],
        bearing: this.springYaw.value + yawShake,
        pitch: safePitch,
      });
    }
  }
}

export const cameraDirector = new CameraDirector();
