import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import destination from '@turf/destination';
import distance from '@turf/distance';
import nearestPointOnLine from '@turf/nearest-point-on-line';
import { cameraDirector } from '../map/CameraDirector.js';
import { frameScheduler } from '../core/FrameScheduler.js';
import { damp } from '../physics/noiseAndWind.js';
import { soundscape } from '../audio/SoundscapeEngine.js';
import { runtime, useNowcastStore } from '../../store/useNowcastStore.js';

/**
 * Beat 5 — Real-World 3D Street Gameplay Engine.
 * - Road-snap spawn via @turf/nearest-point-on-line so player starts on an actual road
 * - Fixed 1/60s Symplectic Euler (Fiedler 2004) + Freya Holmér damping exp(-lambda*dt)
 * - Meteorological +180° wind drag push + snowy icy slide + puddle splash rings
 * - Asymmetric jump gravity + 80ms coyote time + 100ms jump buffer
 * - Zero-GC Float32Array building cache (60m radius, refreshed >25m) + Fauerby tangent wall-sliding
 * - 3D-ray-proportional spring-arm occlusion (0.0° pitch plunge!)
 * - Atomic calculateCameraOptionsFromCameraLngLatAltRotation + sub-pixel map.project feet lock
 * - Throttled (3 Hz) Live Real Street Name HUD + GPS-anchored collectibles
 */

function metersToLngLat(originLng, originLat, eastM, northM) {
  const originMerc = maplibregl.MercatorCoordinate.fromLngLat([originLng, originLat]);
  const scale = originMerc.meterInMercatorCoordinateUnits();
  const pt = new maplibregl.MercatorCoordinate(
    originMerc.x + eastM * scale,
    originMerc.y - northM * scale,
    0
  ).toLngLat();
  return [pt.lng, pt.lat];
}

function lngLatToMeters(originLng, originLat, lng, lat) {
  const originMerc = maplibregl.MercatorCoordinate.fromLngLat([originLng, originLat]);
  const targetMerc = maplibregl.MercatorCoordinate.fromLngLat([lng, lat]);
  const scale = originMerc.meterInMercatorCoordinateUnits();
  return [
    (targetMerc.x - originMerc.x) / scale,
    (originMerc.y - targetMerc.y) / scale,
  ];
}

function extractRoadLines(map, centerLng, centerLat) {
  const lines = [];
  try {
    const feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'transportation' }) || [];
    for (const f of feats) {
      if (!f.geometry) continue;
      if (f.geometry.type === 'LineString' && f.geometry.coordinates.length >= 2) {
        lines.push(f);
      } else if (f.geometry.type === 'MultiLineString') {
        for (const coords of f.geometry.coordinates) {
          if (coords.length >= 2) {
            lines.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: f.properties });
          }
        }
      }
    }
  } catch {
    // ignore if source not ready
  }
  return { lines, fallback: [centerLng, centerLat] };
}

function findNearestRoadSpawn(map, centerLng, centerLat) {
  const { lines, fallback } = extractRoadLines(map, centerLng, centerLat);
  if (lines.length === 0) return { lng: fallback[0], lat: fallback[1], heading: 0 };

  let bestDist = Infinity;
  let bestPt = fallback;
  let bestHeading = 0;

  for (let i = 0; i < Math.min(lines.length, 250); i++) {
    const line = lines[i];
    try {
      const snapped = nearestPointOnLine(line, fallback, { units: 'meters' });
      const d = snapped.properties?.dist ?? Infinity;
      if (d < bestDist) {
        bestDist = d;
        bestPt = snapped.geometry.coordinates;
        const coords = line.geometry.coordinates;
        const idx = Math.min(coords.length - 2, Math.max(0, snapped.properties?.index ?? 0));
        const [x0, y0] = lngLatToMeters(centerLng, centerLat, coords[idx][0], coords[idx][1]);
        const [x1, y1] = lngLatToMeters(centerLng, centerLat, coords[idx + 1][0], coords[idx + 1][1]);
        bestHeading = (Math.atan2(x1 - x0, y1 - y0) * 180) / Math.PI;
      }
    } catch {
      // skip invalid geometry
    }
  }

  if (bestDist > 250) return { lng: fallback[0], lat: fallback[1], heading: 0 };
  return { lng: bestPt[0], lat: bestPt[1], heading: bestHeading };
}

function buildLocalBuildingCache(map, originLng, originLat, radiusM = 65) {
  const buildings = [];
  try {
    const feats = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' }) || [];
    for (const f of feats) {
      if (!f.geometry || f.properties?.hide_3d) continue;
      const rings =
        f.geometry.type === 'Polygon'
          ? [f.geometry.coordinates[0]]
          : f.geometry.type === 'MultiPolygon'
            ? f.geometry.coordinates.map((p) => p[0])
            : [];
      const h = Math.max(6, Number(f.properties?.render_height ?? f.properties?.height ?? 8));

      for (const ring of rings) {
        if (!ring || ring.length < 3) continue;
        const n = ring.length;
        const flat = new Float32Array(n * 2);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;

        for (let i = 0; i < n; i++) {
          const [mx, my] = lngLatToMeters(originLng, originLat, ring[i][0], ring[i][1]);
          flat[i * 2] = mx;
          flat[i * 2 + 1] = my;
          if (mx < minX) minX = mx;
          if (my < minY) minY = my;
          if (mx > maxX) maxX = mx;
          if (my > maxY) maxY = my;
        }
        // Keep only buildings within 65m of cache origin
        if (maxX < -radiusM || minX > radiusM || maxY < -radiusM || minY > radiusM) continue;
        buildings.push({ flat, n, minX, minY, maxX, maxY, height: h });
      }
    }
  } catch {
    // ignore
  }
  return buildings;
}

function pointInFlatPoly(px, py, b) {
  if (px < b.minX || px > b.maxX || py < b.minY || py > b.maxY) return false;
  let inside = false;
  const f = b.flat;
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const xi = f[i * 2], yi = f[i * 2 + 1];
    const xj = f[j * 2], yj = f[j * 2 + 1];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function closestEdgeNormal(px, py, b) {
  const f = b.flat;
  let bestD2 = Infinity;
  let nx = 0, ny = 1;
  for (let i = 0, j = b.n - 1; i < b.n; j = i++) {
    const ax = f[j * 2], ay = f[j * 2 + 1];
    const bx = f[i * 2], by = f[i * 2 + 1];
    const abx = bx - ax, aby = by - ay;
    const len2 = abx * abx + aby * aby;
    if (len2 < 1e-6) continue;
    const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / len2));
    const cx = ax + t * abx, cy = ay + t * aby;
    const dx = px - cx, dy = py - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD2) {
      bestD2 = d2;
      const d = Math.sqrt(d2) || 1;
      nx = dx / d;
      ny = dy / d;
    }
  }
  return [nx, ny];
}

function queryLiveStreetName(map, px, py) {
  try {
    const box = [
      [px - 90, py - 90],
      [px + 90, py + 90],
    ];
    const layers = ['highway-name-major', 'highway-name-minor', 'highway-name-path'].filter((id) => map.getLayer(id));
    if (layers.length > 0) {
      const feats = map.queryRenderedFeatures(box, { layers });
      for (const f of feats) {
        const name = f.properties?.['name:en'] || f.properties?.['name:latin'] || f.properties?.name;
        if (name) return String(name);
      }
    }
  } catch {
    // ignore
  }
  return '';
}

export default function StreetGameEngine({ profile, activeCity, current }) {
  const overlayRef = useRef(null);
  const beat = useNowcastStore((s) => s.beat);
  const profileRef = useRef(profile);
  const currentRef = useRef(current);
  profileRef.current = profile;
  currentRef.current = current;

  useEffect(() => {
    if (beat !== 'beat5_game') return undefined;
    const map = runtime.map;
    const canvas = overlayRef.current;
    if (!map || !canvas) return undefined;
    const ctx = canvas.getContext('2d');

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(window.innerWidth * dpr));
      canvas.height = Math.max(1, Math.floor(window.innerHeight * dpr));
      ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Wait for MapLibre style + road tiles to finish loading before spawning on real street
    let cancelled = false;
    let cleanupGame = null;

    const startStreetPlay = () => {
      if (cancelled) return;
      cleanupGame = initStreetPlay();
    };

    if (map.isStyleLoaded() && map.loaded()) {
      startStreetPlay();
    } else {
      const fallbackTimer = setTimeout(startStreetPlay, 1800);
      const onIdle = () => {
        clearTimeout(fallbackTimer);
        startStreetPlay();
      };
      map.once('idle', onIdle);
      return () => {
        cancelled = true;
        clearTimeout(fallbackTimer);
        map.off('idle', onIdle);
        cleanupGame?.();
      };
    }

    function initStreetPlay() {
    const spawn = findNearestRoadSpawn(map, activeCity.longitude, activeCity.latitude);
    // Double-check Turf point-in-polygon safety
    let originLng = spawn.lng;
    let originLat = spawn.lat;
    try {
      const nearby = map.querySourceFeatures('openmaptiles', { sourceLayer: 'building' }) || [];
      for (const b of nearby) {
        if (b.geometry?.type === 'Polygon' && booleanPointInPolygon([originLng, originLat], b)) {
          const nudged = destination([originLng, originLat], 0.012, spawn.heading + 90, { units: 'kilometers' });
          originLng = nudged.geometry.coordinates[0];
          originLat = nudged.geometry.coordinates[1];
          break;
        }
      }
    } catch {
      // ignore
    }

    runtime.playerLng = originLng;
    runtime.playerLat = originLat;
    runtime.playerAlt = 0;
    runtime.playerSpeed = 0;
    runtime.playerBearing = spawn.heading;
    runtime.playerHeadingDeg = spawn.heading;
    runtime.playerFacing = 1;
    runtime.metersWalked = 0;
    runtime.score = 0;
    runtime.streak = 0;
    runtime.streetName = queryLiveStreetName(map, window.innerWidth * 0.5, window.innerHeight * 0.65) || activeCity.name;

    // Physics state in local meter frame anchored at (originLng, originLat)
    let posX = 0;
    let posY = 0;
    let velX = 0;
    let velY = 0;
    let posZ = 0;
    let velZ = 0;
    let coyoteTimer = 0;
    let jumpBufferTimer = 0;
    let camHeading = spawn.heading;
    let springArm = 1.0;

    // Local 65m zero-GC building cache
    let cacheOriginX = 0;
    let cacheOriginY = 0;
    let buildingCache = buildLocalBuildingCache(map, originLng, originLat, 65);

    // World-anchored GPS collectibles + puddles
    const items = [];
    const spawnItems = (centerLng, centerLat, count = 14) => {
      for (let i = 0; i < count; i++) {
        const angle = Math.random() * 360;
        const distKm = 0.012 + Math.random() * 0.075;
        const pt = destination([centerLng, centerLat], distKm, angle, { units: 'kilometers' }).geometry.coordinates;
        items.push({
          lng: pt[0],
          lat: pt[1],
          kind: i % 4 === 0 && profileRef.current?.isWet ? 'puddle' : 'orb',
          phase: Math.random() * Math.PI * 2,
          collected: false,
        });
      }
    };
    spawnItems(originLng, originLat, 16);

    const splashes = []; // { lng, lat, age }

    // Input listeners
    const keys = new Set();
    const onKeyDown = (e) => {
      if (e.code === 'Escape') {
        useNowcastStore.getState().exitStreetGame();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        jumpBufferTimer = 0.1;
        return;
      }
      keys.add(e.code);
    };
    const onKeyUp = (e) => keys.delete(e.code);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // Swoop camera from skyline down to road-snapped spawn
    let swoopDone = false;
    cameraDirector.startStreetSwoop(originLng, originLat, spawn.heading, () => {
      swoopDone = true;
    });

    let accumulator = 0;
    const FIXED_DT = 1 / 60;
    let streetPollTimer = 0;
    let hudTimer = 0;
    let prevCamHeading = camHeading;

    const unsubPhys = frameScheduler.register('physics', (dt, timeSec) => {
      if (runtime.jumpQueued) {
        jumpBufferTimer = 0.1;
        runtime.jumpQueued = false;
      }

      accumulator = Math.min(0.1, accumulator + dt);

      while (accumulator >= FIXED_DT) {
        accumulator -= FIXED_DT;

        // Read WASD / Arrow / Mobile Joystick input
        let inX = runtime.joyActive ? runtime.joyX : 0;
        let inY = runtime.joyActive ? -runtime.joyY : 0;
        if (keys.has('KeyW') || keys.has('ArrowUp')) inY += 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) inY -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) inX += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) inX -= 1;

        const inMag = Math.hypot(inX, inY);
        if (inMag > 1) {
          inX /= inMag;
          inY /= inMag;
        }

        if (Math.abs(inX) > 0.1) {
          runtime.playerFacing = inX >= 0 ? 1 : -1;
        }

        // Convert camera-relative input to world East/North meters
        const rad = (camHeading * Math.PI) / 180;
        const fwdE = Math.sin(rad);
        const fwdN = Math.cos(rad);
        const rightE = Math.cos(rad);
        const rightN = -Math.sin(rad);

        const maxSpeed = 8.4; // brisk energetic teen jog m/s
        const targetVx = (fwdE * inY + rightE * inX) * maxSpeed;
        const targetVy = (fwdN * inY + rightN * inX) * maxSpeed;

        // Weather physics: snowy ice slide vs dry asphalt friction + aerodynamic wind push
        const prof = profileRef.current;
        const friction = prof?.isSnow ? 2.1 : prof?.isWet ? 9.5 : 12.0;
        velX = damp(velX, targetVx, friction, FIXED_DT);
        velY = damp(velY, targetVy, friction, FIXED_DT);

        // Meteorological +180° wind-from flip -> gentle aerodynamic push
        const windKmh = runtime.gustWindKmh || 0;
        if (windKmh > 14) {
          const wMs = windKmh / 3.6;
          const wRad = runtime.windDirRad || 0;
          const wE = -Math.sin(wRad) * wMs;
          const wN = -Math.cos(wRad) * wMs;
          const relX = wE - velX;
          const relY = wN - velY;
          const relMag = Math.hypot(relX, relY);
          const push = 0.0067 * relMag;
          velX += push * relX * FIXED_DT;
          velY += push * relY * FIXED_DT;
        }

        // Step candidate XY & Fauerby tangent wall-sliding against zero-GC building cache
        let nextX = posX + velX * FIXED_DT;
        let nextY = posY + velY * FIXED_DT;

        for (let iter = 0; iter < 2; iter++) {
          let hit = false;
          for (let bIdx = 0; bIdx < buildingCache.length; bIdx++) {
            const b = buildingCache[bIdx];
            if (pointInFlatPoly(nextX, nextY, b)) {
              const [nx, ny] = closestEdgeNormal(posX, posY, b);
              const dot = velX * nx + velY * ny;
              if (dot < 0) {
                velX -= dot * nx;
                velY -= dot * ny;
              }
              nextX = posX + velX * FIXED_DT + nx * 0.12;
              nextY = posY + velY * FIXED_DT + ny * 0.12;
              hit = true;
              break;
            }
          }
          if (!hit) break;
        }

        const stepDist = Math.hypot(nextX - posX, nextY - posY);
        posX = nextX;
        posY = nextY;
        runtime.metersWalked += stepDist;

        // Asymmetric jump physics (H = 2.0m, ta = 0.34s) + coyote time + jump buffer
        const gRise = 34.6;
        const gFall = gRise * 1.45;
        const vJump = 11.76;

        if (posZ <= 0.001) {
          coyoteTimer = 0.08;
          runtime.playerOnGround = true;
        } else {
          coyoteTimer = Math.max(0, coyoteTimer - FIXED_DT);
          runtime.playerOnGround = false;
        }
        jumpBufferTimer = Math.max(0, jumpBufferTimer - FIXED_DT);

        if (jumpBufferTimer > 0 && coyoteTimer > 0) {
          velZ = vJump;
          posZ = 0.02;
          coyoteTimer = 0;
          jumpBufferTimer = 0;
          if (prof?.isWet) {
            soundscape.triggerBubblePlop(1.8, 0.09);
            splashes.push({ lng: runtime.playerLng, lat: runtime.playerLat, age: 0 });
          }
        }

        if (posZ > 0 || velZ > 0) {
          velZ -= (velZ > 0 ? gRise : gFall) * FIXED_DT;
          posZ += velZ * FIXED_DT;
          if (posZ <= 0) {
            posZ = 0;
            velZ = 0;
            if (prof?.isWet) {
              soundscape.triggerBubblePlop(1.5, 0.1);
              splashes.push({ lng: runtime.playerLng, lat: runtime.playerLat, age: 0 });
            }
          }
        }

        // Update player 360° 3D heading + GPS coordinates
        const speed = Math.hypot(velX, velY);
        runtime.playerSpeed = speed;
        if (speed > 0.35) {
          runtime.playerHeadingDeg = (Math.atan2(velX, velY) * 180) / Math.PI;
        }
        if (inY > 0.25 && speed > 1.2) {
          const moveHeading = (Math.atan2(velX, velY) * 180) / Math.PI;
          const diff = (((moveHeading - camHeading) * Math.PI) / 180);
          const shortDeg = (Math.atan2(Math.sin(diff), Math.cos(diff)) * 180) / Math.PI;
          camHeading = (camHeading + shortDeg * FIXED_DT * 1.65 + 360) % 360;
        }

        // Update player GPS coordinates
        const [pLng, pLat] = metersToLngLat(originLng, originLat, posX, posY);
        runtime.playerLng = pLng;
        runtime.playerLat = pLat;
        runtime.playerAlt = posZ;
        runtime.playerBearing = camHeading;
      }

      // Refresh local 65m building cache only when player moves >25m from cache center
      if (Math.hypot(posX - cacheOriginX, posY - cacheOriginY) > 25) {
        cacheOriginX = posX;
        cacheOriginY = posY;
        const [cLng, cLat] = metersToLngLat(originLng, originLat, posX, posY);
        buildingCache = buildLocalBuildingCache(map, cLng, cLat, 65);
      }

      // Check GPS collectible pickups & puddles (< 6m radius)
      let activeOrbs = 0;
      for (let i = 0; i < items.length; i++) {
        const it = items[i];
        if (it.collected) continue;
        if (it.kind === 'orb') activeOrbs++;
        const dMeters = distance([runtime.playerLng, runtime.playerLat], [it.lng, it.lat], { units: 'meters' });
        if (dMeters < 6.0) {
          if (it.kind === 'orb') {
            it.collected = true;
            runtime.score += 25;
            runtime.streak += 1;
            soundscape.playCollectChime(runtime.streak);
          } else if (it.kind === 'puddle' && posZ < 0.35 && runtime.playerSpeed > 1.0) {
            it.collected = true;
            splashes.push({ lng: it.lng, lat: it.lat, age: 0 });
            soundscape.triggerBubblePlop(1.4, 0.11);
          }
        }
      }
      if (activeOrbs < 5) {
        spawnItems(runtime.playerLng, runtime.playerLat, 10);
      }

      // True street-level 3D-Ray-Proportional Spring-Arm (pitch 83.2°, camAlt 3.6m, arm 12m!)
      if (swoopDone) {
        const cRad = (camHeading * Math.PI) / 180;
        const fwdE = Math.sin(cRad);
        const fwdN = Math.cos(cRad);
        const armMax = 12.0;
        const altEye0 = 3.6 + posZ * 0.25; // 25% vertical jump decoupling
        const altPivot = 1.6 + posZ * 0.25;

        let minScale = 1.0;
        for (let step = 1; step <= 6; step++) {
          const t = step / 6;
          const rx = posX - fwdE * armMax * t;
          const ry = posY - fwdN * armMax * t;
          const rz = altPivot + t * (altEye0 - altPivot);
          for (let bIdx = 0; bIdx < buildingCache.length; bIdx++) {
            const b = buildingCache[bIdx];
            if (b.height > rz - 1.2 && pointInFlatPoly(rx, ry, b)) {
              minScale = Math.min(minScale, Math.max(0.32, t - 1.5 / armMax));
              break;
            }
          }
        }

        const lambda = minScale < springArm ? 22.0 : 4.5;
        springArm = damp(springArm, minScale, lambda, dt);

        const camDist = armMax * springArm;
        const camAlt = altPivot + springArm * (altEye0 - altPivot);
        const [camLng, camLat] = metersToLngLat(
          originLng,
          originLat,
          posX - fwdE * camDist,
          posY - fwdN * camDist
        );

        // Atomic MapLibre v6.22 chase camera jumpTo with real turn banking yawRate
        const dYaw = (((camHeading - prevCamHeading + 540) % 360) - 180);
        const yawRateDegSec = dYaw / Math.max(0.001, dt);
        prevCamHeading = camHeading;

        cameraDirector.applyChaseCamera({
          camLng,
          camLat,
          camAlt,
          targetBearing: camHeading,
          targetPitch: 83.2,
          speedRatio: runtime.playerSpeed / 8.4,
          yawRateDegSec,
          dt,
          timeSec,
        });

        runtime.charScale = Math.max(1.0, Math.min(1.45, Math.pow(1.0 / springArm, 0.45)));
      }

      // Immediately project feetPx in the EXACT same frame after jumpTo!
      const feet = map.project([runtime.playerLng, runtime.playerLat]);
      runtime.feetX = feet.x;
      runtime.feetY = feet.y;

      // Throttle Live Street Name lookup (3 Hz) & HUD updates (10 Hz)
      streetPollTimer += dt;
      if (streetPollTimer >= 0.33) {
        streetPollTimer = 0;
        const found = queryLiveStreetName(map, feet.x, feet.y);
        if (found) runtime.streetName = found;
      }
      hudTimer += dt;
      if (hudTimer >= 0.1) {
        hudTimer = 0;
        runtime.onGameHudTick?.();
      }

      // Render world-anchored GPS collectibles & puddle splash rings
      if (ctx) {
        ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
        const kind = profileRef.current?.gameMode?.collectible || 'sunbeam';

        for (let i = 0; i < items.length; i++) {
          const it = items[i];
          if (it.collected) continue;
          const pt = map.project([it.lng, it.lat]);
          if (pt.x < -40 || pt.x > window.innerWidth + 40 || pt.y < -40 || pt.y > window.innerHeight + 40) continue;

          if (it.kind === 'puddle') {
            ctx.beginPath();
            ctx.ellipse(pt.x, pt.y, 18, 8, 0, 0, Math.PI * 2);
            ctx.fillStyle = 'rgba(125, 211, 252, 0.22)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(186, 230, 253, 0.48)';
            ctx.lineWidth = 1.2;
            ctx.stroke();
          } else {
            const bob = Math.sin(timeSec * 3.5 + it.phase) * 4;
            const color =
              kind === 'snowflake'
                ? '#fde047'
                : kind === 'raindrop'
                  ? '#38bdf8'
                  : kind === 'lantern' || kind === 'firefly'
                    ? '#fbbf24'
                    : '#fef08a';

            const grad = ctx.createRadialGradient(pt.x, pt.y - 14 + bob, 2, pt.x, pt.y - 14 + bob, 18);
            grad.addColorStop(0, color);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y - 14 + bob, 18, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(pt.x, pt.y - 14 + bob, 4.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Animated concentric puddle splash rings
        for (let i = splashes.length - 1; i >= 0; i--) {
          const sp = splashes[i];
          sp.age += dt;
          if (sp.age > 0.75) {
            splashes.splice(i, 1);
            continue;
          }
          const pt = map.project([sp.lng, sp.lat]);
          const prog = sp.age / 0.75;
          ctx.beginPath();
          ctx.ellipse(pt.x, pt.y, 10 + prog * 34, 5 + prog * 15, 0, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(186, 230, 253, ${(1 - prog) * 0.72})`;
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    });

    return () => {
      unsubPhys();
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      runtime.joyX = 0;
      runtime.joyY = 0;
      runtime.joyActive = false;
    };
    }

    return () => {
      cancelled = true;
      cleanupGame?.();
    };
  }, [beat, activeCity]);

  if (beat !== 'beat5_game') return null;

  return (
    <canvas
      ref={overlayRef}
      className="fixed inset-0 w-full h-full z-10 pointer-events-none"
      aria-hidden="true"
    />
  );
}
