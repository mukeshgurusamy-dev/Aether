import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { cameraDirector } from './CameraDirector.js';
import { computeSolarState, synthesizeAtmospherePalette } from './skyPhysics.js';
import { createTeen3DLayer } from '../character/TeenCharacter3DLayer.js';
import { hardwareGovernor, isMobileDevice } from '../core/HardwareGovernor.js';
import { frameScheduler } from '../core/FrameScheduler.js';
import { runtime, useNowcastStore } from '../../store/useNowcastStore.js';
import { lerpHexOklab } from '../../utils/colorAndContrast.js';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';

function toggleNonEssentialPois(map, visible) {
  const style = map.getStyle();
  if (!style || !style.layers) return;
  const val = visible ? 'visible' : 'none';
  for (const layer of style.layers) {
    if (
      layer.type === 'symbol' &&
      (layer.id.startsWith('poi_') ||
        layer.id.startsWith('poi-') ||
        layer.id.startsWith('water_name') ||
        layer.id.startsWith('place_'))
    ) {
      try {
        map.setLayoutProperty(layer.id, 'visibility', val);
      } catch {
        // ignore missing layer
      }
    }
  }
}

function applyBuildingAndRoadStyling(map, palette, profile) {
  const style = map.getStyle();
  if (!style || !style.layers) return;

  if (map.getLayer('building-3d')) {
    try {
      map.setPaintProperty('building-3d', 'fill-extrusion-color', palette.buildingColor);
      map.setPaintProperty('building-3d', 'fill-extrusion-opacity', profile.isFog ? 0.78 : 0.92);
      map.setPaintProperty('building-3d', 'fill-extrusion-height', [
        'max',
        ['coalesce', ['get', 'render_height'], ['get', 'height'], 8],
        6,
      ]);
    } catch {
      // ignore if style differs
    }
  }

  // Tint background land/water subtly for night, snow, rain, storm cohesion
  const groundTint = profile.isSnow
    ? profile.isNight
      ? '#26344d'
      : '#e2eaf2'
    : profile.isNight || profile.isStorm
      ? lerpHexOklab('#101726', palette.fog, 0.25)
      : profile.isRain
        ? lerpHexOklab('#2c3a49', palette.fog, 0.35)
        : profile.isDustHaze
          ? lerpHexOklab('#b39268', palette.fog, 0.35)
          : null;

  if (groundTint && map.getLayer('background')) {
    try {
      map.setPaintProperty('background', 'background-color', groundTint);
    } catch {
      // ignore
    }
  }
}

export default function RealWorldMap({ effectiveCurrent, profile, activeCity, isScrubbing, effectiveDate, overrides }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const lastCityIdRef = useRef(null);
  const scrubbingRef = useRef(isScrubbing);
  const profileRef = useRef(profile);
  scrubbingRef.current = isScrubbing;
  profileRef.current = profile;

  // Initialize MapLibre GL JS v6 once (zero React churn!)
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const mobile = isMobileDevice();
    const initialCity = useNowcastStore.getState().activeCity;

    if (typeof maplibregl.prewarm === 'function') {
      maplibregl.prewarm();
    }
    if (typeof maplibregl.setWorkerUrl === 'function') {
      maplibregl.setWorkerUrl(maplibreWorkerUrl);
    }

    const map = new maplibregl.Map({
      container: el,
      style: STYLE_URL,
      validateStyle: false,
      center: [initialCity.longitude, initialCity.latitude],
      zoom: 16.5,
      pitch: 80,
      bearing: -16,
      maxPitch: 85,
      centerClampedToGround: false,
      rollEnabled: false,
      pixelRatio: Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2.0),
      maxTileCacheSize: mobile ? 35 : 80,
      fadeDuration: 0,
      refreshExpiredTiles: false,
      attributionControl: { compact: true },
      canvasContextAttributes: {
        antialias: !mobile,
        preserveDrawingBuffer: false,
        powerPreference: 'default',
      },
    });

    mapRef.current = map;
    runtime.map = map;
    lastCityIdRef.current = initialCity.id;

    map.once('style.load', () => {
      try {
        map.setSourceTileLodParams(4.0, mobile ? 1.5 : 2.0, 'openmaptiles');
      } catch {
        // graceful fallback if source name changes
      }
      cameraDirector.attach(map);
      const h = el.clientHeight || window.innerHeight;
      map.setPadding({ top: Math.round(h * 0.1), bottom: 0, left: 0, right: 0 });
      try {
        map.addLayer(createTeen3DLayer(() => profileRef.current));
      } catch (e) {
        console.warn('3D teen layer error:', e);
      }
      runtime.isMapReady = true;

      // Gate Beat 1 glass shatter on map.once('idle') with 1.5s timeout cap
      let fired = false;
      const markReady = () => {
        if (fired) return;
        fired = true;
        useNowcastStore.getState().setMapIdleReady(true);
      };
      map.once('idle', markReady);
      setTimeout(markReady, 1500);
    });

    const unsubGov = hardwareGovernor.subscribe((govProfile) => {
      if (!mapRef.current) return;
      try {
        map.setPixelRatio(Math.min(window.devicePixelRatio || 1, govProfile.mapDprCap));
        map.setSourceTileLodParams(govProfile.lodMaxZoomLevels, govProfile.lodTileRatio, 'openmaptiles');
      } catch {
        // ignore before style load
      }
    });

    const unsubFrame = frameScheduler.register('camera', (dt, timeSec) => {
      cameraDirector.update(dt, timeSec, { isScrubbing: scrubbingRef.current });
    });

    const onResize = () => {
      if (!mapRef.current) return;
      map.resize();
      if (cameraDirector.mode !== 'beat5_game' && cameraDirector.mode !== 'zen') {
        const h = el.clientHeight || window.innerHeight;
        map.setPadding({ top: Math.round(h * 0.1), bottom: 0, left: 0, right: 0 });
      }
    };
    window.addEventListener('resize', onResize);

    return () => {
      window.removeEventListener('resize', onResize);
      unsubFrame();
      unsubGov();
      runtime.isMapReady = false;
      runtime.map = null;
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Fly to new city when activeCity changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !activeCity) return;
    if (lastCityIdRef.current === activeCity.id) return;
    lastCityIdRef.current = activeCity.id;
    cameraDirector.flyToCity(activeCity);
  }, [activeCity]);

  // Apply dynamic solar lighting, 7-key physical sky & weather building tinting
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !effectiveCurrent || !profile || !activeCity) return;

    const applyLook = () => {
      const solar = computeSolarState(effectiveDate || new Date(), activeCity.latitude, activeCity.longitude, overrides);
      const palette = synthesizeAtmospherePalette({
        solar,
        current: effectiveCurrent,
        profile,
        visibilityMeters: effectiveCurrent.visibility ?? 15000,
      });

      runtime.solarAltDeg = solar.altitudeDeg;
      runtime.solarAzDeg = solar.azimuthDeg;
      runtime.skyHex = palette.skyTop;
      runtime.horizonHex = palette.horizon;
      runtime.fogHex = palette.fog;
      runtime.skyBrightness = palette.brightness;

      try {
        map.setSky(palette.mapSky);
      } catch {
        // ignore if style still loading
      }
      try {
        map.setLight(palette.mapLight);
      } catch {
        // ignore if style still loading
      }
      applyBuildingAndRoadStyling(map, palette, profile);
    };

    if (map.isStyleLoaded()) {
      applyLook();
    } else {
      map.once('style.load', applyLook);
    }
  }, [effectiveCurrent, profile, activeCity, effectiveDate, overrides]);

  // Sync CameraDirector mode & Beat 5 POI symbol hiding
  const beat = useNowcastStore((s) => s.beat);
  const zenMode = useNowcastStore((s) => s.zenMode);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (zenMode) {
      cameraDirector.setMode('zen');
      return;
    }

    if (beat === 'beat5_game') {
      if (map.isStyleLoaded()) toggleNonEssentialPois(map, false);
    } else {
      if (map.isStyleLoaded()) toggleNonEssentialPois(map, true);
      if (beat === 'beat1_intro') cameraDirector.setMode('beat1_arrival');
      else if (beat === 'beat2_run') cameraDirector.setMode('beat2_run');
      else if (beat === 'beat3_wave' || beat === 'beat4_cta') cameraDirector.setMode('beat3_cta');
    }
  }, [beat, zenMode]);

  return (
    <div
      ref={containerRef}
      className={`fixed inset-0 w-full h-full transition-opacity duration-500 ${
        beat === 'beat5_game'
          ? 'z-0 opacity-100 pointer-events-auto'
          : '-z-10 opacity-0 pointer-events-none'
      }`}
      aria-label="Live 3D city map"
      aria-hidden={beat !== 'beat5_game'}
    />
  );
}
