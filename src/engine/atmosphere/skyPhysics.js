import * as SunCalc from 'suncalc';
import { lerpHexOklab } from '../../utils/colorAndContrast.js';
import { ineichenLinkeTurbidity, kastenYoungAirMass } from '../../utils/insights.js';

/**
 * Physical sky radiance & lighting synthesizer combining:
 * - suncalc v2.1.4 (verified DEGREES, North-clockwise azimuth)
 * - Kasten & Young (1989) horizon-safe optical air mass
 * - Exact Ineichen (2008) Linke Turbidity from live Open-Meteo aerosol_optical_depth (r_p = p0/p)
 * - Bounded twilight & weather palettes feeding all 7 MapLibre setSky keys + setLight({ anchor: 'map' })
 */

export function computeSolarState(date, lat, lng, overrides = {}) {
  const safeDate = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date();
  const safeLat = Number.isFinite(lat) ? lat : 0;
  const safeLng = Number.isFinite(lng) ? lng : 0;
  const pos = SunCalc.getPosition(safeDate, safeLat, safeLng);
  const times = SunCalc.getTimes(safeDate, safeLat, safeLng);
  const moon = SunCalc.getMoonIllumination(safeDate);
  const moonPos = SunCalc.getMoonPosition(safeDate, safeLat, safeLng);

  const rawAlt = overrides.solarAltOverride ?? pos.altitude;
  const rawAz = overrides.solarAzOverride ?? pos.azimuth;
  const altitudeDeg = Number.isFinite(rawAlt) ? rawAlt : 35;
  const azimuthDeg = Number.isFinite(rawAz) ? rawAz : 180;
  const airMass = kastenYoungAirMass(altitudeDeg);

  // Determine morning vs evening relative to solar noon
  const noonTime = times.solarNoon instanceof Date && !Number.isNaN(times.solarNoon.getTime())
    ? times.solarNoon.getTime()
    : safeDate.getTime();
  const isMorning = safeDate.getTime() <= noonTime;

  return {
    altitudeDeg,
    azimuthDeg,
    airMass,
    isMorning,
    sunrise: times.sunrise instanceof Date && !Number.isNaN(times.sunrise.getTime()) ? times.sunrise : null,
    sunset: times.sunset instanceof Date && !Number.isNaN(times.sunset.getTime()) ? times.sunset : null,
    alwaysUp: Boolean(times.alwaysUp),
    alwaysDown: Boolean(times.alwaysDown),
    moon,
    moonPos,
  };
}

/**
 * Classifies a city into a Living Horizon silhouette biome ('coastal' | 'alpine' | 'desert' | 'urban')
 * using Open-Meteo elevation, latitude, and known coastal/arid city geography.
 */
export function detectCityBiome(city = {}, current = null) {
  const name = (city?.name || '').toLowerCase();
  const elev = city?.elevation ?? 25;
  const lat = Math.abs(city?.latitude ?? 20);
  const humidity = current?.relative_humidity_2m ?? 55;

  if (
    elev >= 750 ||
    /zurich|denver|kathmandu|innsbruck|reykjavik|chamonix|banff|queenstown|shimla|leh|cusco|aspen/.test(name)
  ) {
    return 'alpine';
  }
  if (
    /dubai|cairo|riyadh|doha|phoenix|las vegas|marrakech|abu dhabi|muscat|jaipur|tucson/.test(name) ||
    (lat >= 15 && lat <= 35 && humidity <= 28 && elev < 750)
  ) {
    return 'desert';
  }
  if (
    /chennai|mumbai|kochi|goa|sydney|miami|san francisco|lisbon|barcelona|rio|singapore|hong kong|honolulu|cape town|oslo|vancouver|seattle|athens|venice/.test(
      name
    )
  ) {
    return 'coastal';
  }
  return 'urban';
}

export function synthesizeAtmospherePalette({ solar, current, profile, visibilityMeters = 15000 }) {
  const alt = solar.altitudeDeg;
  const azimuthDeg = solar.azimuthDeg ?? 180;
  const cloud = Math.max(0, Math.min(1, (current?.cloud_cover ?? 20) / 100));
  const tl2 = ineichenLinkeTurbidity({
    aod550: current?.aerosol_optical_depth,
    pm25: current?.pm2_5 ?? 12,
    surfacePressure: current?.surface_pressure ?? 1013.25,
    tempC: current?.temperature_2m ?? 22,
    dewPointC: current?.dew_point_2m ?? 14,
  });

  // Normalized turbidity haze factor (0 = crisp Reykjavik, 1 = hazy Delhi/desert)
  const haze = Math.max(0, Math.min(1, (tl2 - 2.2) / 6.5));

  // Base clear-sky anchor colors across solar elevation bands (Oklab-blended)
  let skyTop = '#070d1f';
  let horizon = '#1c2b4a';
  let fog = '#16233d';
  let lightColor = '#7f98c7';
  let lightIntensity = 0.22;
  let buildingColor = '#1e2942';
  let brightness = 0.14;
  let ambientTint = '#8aa4d6';

  if (alt <= -14) {
    // Deep Astronomical Night
    skyTop = '#050a18';
    horizon = '#101d38';
    fog = '#0d172e';
    lightColor = '#6f87b8';
    lightIntensity = 0.2;
    buildingColor = '#18243d';
    brightness = 0.12;
    ambientTint = '#7f99cc';
  } else if (alt <= -5) {
    // Deep Twilight -> Blue Hour
    const t = (alt + 14) / 9;
    skyTop = lerpHexOklab('#050a18', '#142954', t);
    horizon = lerpHexOklab('#101d38', '#426196', t);
    fog = lerpHexOklab('#0d172e', '#314975', t);
    lightColor = lerpHexOklab('#6f87b8', '#9eb8e6', t);
    lightIntensity = 0.2 + t * 0.15;
    buildingColor = lerpHexOklab('#18243d', '#2b3f63', t);
    brightness = 0.12 + t * 0.18;
    ambientTint = lerpHexOklab('#7f99cc', '#a2b9de', t);
  } else if (alt <= 2) {
    // Civil Dawn/Dusk -> Sunrise/Sunset
    const t = (alt + 5) / 7;
    skyTop = lerpHexOklab('#142954', '#2c4f8a', t);
    horizon = lerpHexOklab('#426196', '#f2955e', t);
    fog = lerpHexOklab('#314975', '#d98a64', t);
    lightColor = lerpHexOklab('#9eb8e6', '#ffbc82', t);
    lightIntensity = 0.35 + t * 0.35;
    buildingColor = lerpHexOklab('#2b3f63', '#6e6578', t);
    brightness = 0.3 + t * 0.26;
    ambientTint = lerpHexOklab('#a2b9de', '#ffcb9e', t);
  } else if (alt <= 14) {
    // Golden Hour -> Crisp Morning/Afternoon
    const t = (alt - 2) / 12;
    skyTop = lerpHexOklab('#2c4f8a', '#2468b8', t);
    horizon = lerpHexOklab('#f2955e', '#b9d8f5', t);
    fog = lerpHexOklab('#d98a64', '#b4d0eb', t);
    lightColor = lerpHexOklab('#ffbc82', '#fff0d8', t);
    lightIntensity = 0.7 + t * 0.15;
    buildingColor = lerpHexOklab('#6e6578', '#c6d1df', t);
    brightness = 0.56 + t * 0.24;
    ambientTint = lerpHexOklab('#ffcb9e', '#fff6e8', t);
  } else {
    // Bright Day -> High Noon
    const t = Math.min(1, (alt - 14) / 40);
    skyTop = lerpHexOklab('#2468b8', '#1559ad', t);
    horizon = lerpHexOklab('#b9d8f5', '#cfe6fb', t);
    fog = lerpHexOklab('#b4d0eb', '#c6ddf2', t);
    lightColor = '#fff7e8';
    lightIntensity = 0.85;
    buildingColor = lerpHexOklab('#c6d1df', '#dce4ee', t);
    brightness = 0.8 + t * 0.1;
    ambientTint = '#ffffff';
  }

  // Apply physical Ineichen turbidity warm-haze washout (only noticeable during daytime/twilight)
  if (alt > -4 && haze > 0.05) {
    const hAmt = haze * (alt > 12 ? 0.38 : 0.25);
    skyTop = lerpHexOklab(skyTop, '#8fa3b5', hAmt * 0.6);
    horizon = lerpHexOklab(horizon, '#e5cfb0', hAmt);
    fog = lerpHexOklab(fog, '#dfd0b8', hAmt);
  }

  // Weather-specific atmospheric transformations
  if (profile.isStorm) {
    skyTop = lerpHexOklab(skyTop, '#0d1321', 0.88);
    horizon = lerpHexOklab(horizon, '#253147', 0.85);
    fog = lerpHexOklab(fog, '#1c2638', 0.88);
    lightColor = '#8ea6cf';
    lightIntensity = 0.28;
    buildingColor = lerpHexOklab(buildingColor, '#1f293b', 0.78);
    brightness = 0.22;
    ambientTint = '#8fa4c8';
  } else if (profile.isRain) {
    const amt = profile.isNight ? 0.65 : 0.72;
    skyTop = lerpHexOklab(skyTop, profile.isNight ? '#11192c' : '#2f435a', amt);
    horizon = lerpHexOklab(horizon, profile.isNight ? '#24324a' : '#6c8094', amt);
    fog = lerpHexOklab(fog, profile.isNight ? '#1d293e' : '#607488', amt);
    buildingColor = lerpHexOklab(buildingColor, profile.isNight ? '#1f2b40' : '#6f7e8e', 0.62);
    brightness = profile.isNight ? 0.18 : 0.48;
    lightIntensity *= 0.65;
    ambientTint = profile.isNight ? '#8ca4c4' : '#bccbd9';
  } else if (profile.isSnow) {
    const amt = profile.isNight ? 0.6 : 0.78;
    skyTop = lerpHexOklab(skyTop, profile.isNight ? '#1b263d' : '#7890aa', amt);
    horizon = lerpHexOklab(horizon, profile.isNight ? '#3d4f6e' : '#dbe5ef', amt);
    fog = lerpHexOklab(fog, profile.isNight ? '#33435e' : '#e3eaf2', amt);
    buildingColor = lerpHexOklab(buildingColor, profile.isNight ? '#445572' : '#eef3f8', 0.78);
    brightness = profile.isNight ? 0.28 : 0.76;
    ambientTint = profile.isNight ? '#c2d4ed' : '#eef5fc';
  } else if (profile.isFog) {
    skyTop = lerpHexOklab(skyTop, profile.isNight ? '#1e2736' : '#8d9aa6', 0.8);
    horizon = lerpHexOklab(horizon, profile.isNight ? '#364152' : '#cfd6dc', 0.85);
    fog = lerpHexOklab(fog, profile.isNight ? '#2f3a4a' : '#d5dce2', 0.9);
    buildingColor = lerpHexOklab(buildingColor, profile.isNight ? '#2e3948' : '#b2bcc6', 0.68);
    brightness = profile.isNight ? 0.22 : 0.64;
    ambientTint = profile.isNight ? '#a7b4c4' : '#dbe1e6';
  } else if (profile.isDustHaze) {
    skyTop = lerpHexOklab(skyTop, '#8a6842', 0.68);
    horizon = lerpHexOklab(horizon, '#d8aa72', 0.78);
    fog = lerpHexOklab(fog, '#cfa06a', 0.82);
    buildingColor = lerpHexOklab(buildingColor, '#b59268', 0.58);
    lightColor = '#f5cb93';
    brightness = 0.62;
    ambientTint = '#f0cba0';
  } else if (profile.isHeatwave) {
    skyTop = lerpHexOklab(skyTop, '#1f5ea8', 0.3);
    horizon = lerpHexOklab(horizon, '#ffe3b3', 0.52);
    fog = lerpHexOklab(fog, '#f5d8aa', 0.45);
    lightColor = '#fff0c7';
    lightIntensity = 0.95;
    ambientTint = '#fff2cf';
  } else if (profile.isOvercast && !profile.isNight) {
    skyTop = lerpHexOklab(skyTop, '#56687c', cloud * 0.65);
    horizon = lerpHexOklab(horizon, '#b4c0cc', cloud * 0.6);
    fog = lerpHexOklab(fog, '#a8b5c2', cloud * 0.55);
    brightness = Math.max(0.5, brightness - cloud * 0.14);
  } else if (cloud > 0.3 && !profile.isNight) {
    skyTop = lerpHexOklab(skyTop, '#506782', (cloud - 0.3) * 0.4);
    horizon = lerpHexOklab(horizon, '#c0ccd8', (cloud - 0.3) * 0.35);
  }

  if (profile.isAurora) {
    skyTop = '#040914';
    horizon = '#0e2838';
    fog = '#091b29';
    buildingColor = '#142636';
    brightness = 0.15;
    ambientTint = '#74d6b8';
  }

  // Koschmieder visibility law coupling -> MapLibre fog-ground-blend
  const visKm = Math.max(0.2, (visibilityMeters || 15000) / 1000);
  const fogGroundBlend =
    profile.isFog || profile.isDustHaze || visKm < 2.5
      ? Math.max(0.25, Math.min(0.55, visKm / 5.0))
      : profile.isSnow || profile.isStorm
        ? 0.58
        : 0.86;

  // All 7 MapLibre GL JS v6 sky keys
  const mapSky = {
    'sky-color': skyTop,
    'sky-horizon-blend': profile.isFog || profile.isDustHaze ? 0.78 : 0.56,
    'horizon-color': horizon,
    'horizon-fog-blend': profile.isFog || profile.isDustHaze ? 0.85 : 0.62,
    'fog-color': fog,
    'fog-ground-blend': fogGroundBlend,
    'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 0, 1, 12, 0.9, 17, 0.72],
  };

  // MapLibre setLight (verified: anchor: 'map' locks sun to compass North!)
  const polarDeg = Math.max(12, Math.min(88, 90 - Math.max(0, alt)));
  const mapLight = {
    anchor: 'map',
    position: [1.5, ((azimuthDeg % 360) + 360) % 360, polarDeg],
    color: lightColor,
    intensity: Math.max(0.18, Math.min(1.0, lightIntensity)),
  };

  return {
    tl2,
    airMass: solar.airMass,
    skyTop,
    horizon,
    fog,
    buildingColor,
    lightColor,
    lightIntensity,
    brightness,
    ambientTint,
    isGoldenHour: alt >= -3 && alt <= 12,
    mapSky,
    mapLight,
  };
}
