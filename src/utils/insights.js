/**
 * Biometeorology, atmospheric physics indices, US EPA 2024 AQI fallback,
 * and plain-English Dark-Sky-style atmospheric whispers.
 */

// Magnus-Tetens saturation vapor pressure (hPa)
export function vaporPressureHpa(tempC) {
  return 6.1078 * Math.exp((17.27 * tempC) / (237.3 + tempC));
}

// Leckner (1978) column precipitable water proxy (cm)
export function precipitableWaterCm(tempC, dewPointC) {
  const e0 = vaporPressureHpa(dewPointC);
  return Math.max(0.1, (49.3 * e0) / (tempC + 273.15));
}

// Exact Ineichen (2008) Linke Turbidity with pressure ratio rp = p0 / p
export function ineichenLinkeTurbidity({ aod550, pm25 = 12, surfacePressure = 1013.25, tempC = 20, dewPointC = 12 }) {
  const p = Math.max(400, surfacePressure || 1013.25);
  const rp = 1013.25 / p;
  const aod =
    aod550 != null && Number.isFinite(aod550)
      ? Math.max(0.03, Math.min(2.0, aod550))
      : Math.max(0.05, Math.min(1.5, (pm25 || 12) / 60));
  const w = precipitableWaterCm(tempC, dewPointC);
  const tl2 =
    3.91 * aod * Math.exp(0.689 * rp) +
    0.376 * Math.log(Math.max(w, 0.1)) +
    (2 + 0.54 * rp - 0.5 * rp * rp + 0.16 * rp * rp * rp);
  return Math.max(1.8, Math.min(12.0, tl2));
}

// Kasten & Young (1989) horizon-safe optical air mass (zero Infinity/NaN at sunset)
export function kastenYoungAirMass(solarAltDeg) {
  const gamma = Math.max(solarAltDeg, -0.5);
  return 1 / (Math.sin((gamma * Math.PI) / 180) + 0.50572 * Math.pow(gamma + 6.07995, -1.6364));
}

// Steadman (1984) universal apparent temperature (shade)
export function steadmanApparentTemp(tempC, rh, windSpeedKmh) {
  const e0 = (rh / 100) * vaporPressureHpa(tempC);
  const vMs = windSpeedKmh / 3.6;
  return tempC + 0.33 * e0 - 0.7 * vMs - 4.0;
}

// Stull (2011) wet-bulb temperature (MAE < 0.3°C)
export function stullWetBulb(tempC, rh) {
  const r = Math.max(5, Math.min(100, rh));
  return (
    tempC * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) +
    Math.atan(tempC + r) -
    Math.atan(r - 1.676331) +
    0.00391838 * Math.pow(r, 1.5) * Math.atan(0.023101 * r) -
    4.686035
  );
}

// Kasten-Czeplak (1980) cloud UV attenuation
export function attenuateUvByCloud(clearUv, cloudCoverPct) {
  const c = Math.max(0, Math.min(1, cloudCoverPct / 100));
  return clearUv * (1 - 0.75 * Math.pow(c, 3.4));
}

// Beaufort wind scale
export function beaufortScale(windKmh) {
  const vMs = Math.max(0, windKmh) / 3.6;
  return Math.min(12, Math.round(Math.pow(vMs / 0.836, 2 / 3)));
}

// US EPA 2024 Revised PM2.5 AQI (Good/Moderate tightened to 9.0 ug/m3)
const PM25_BREAKPOINTS_2024 = [
  [0, 9.0, 0, 50],
  [9.1, 35.4, 51, 100],
  [35.5, 55.4, 101, 150],
  [55.5, 125.4, 151, 200],
  [125.5, 225.4, 201, 300],
  [225.5, 500.4, 301, 500],
];

export function computeEpaAqi2024(pm25) {
  if (pm25 == null || !Number.isFinite(pm25) || pm25 < 0) return null;
  const c = Math.floor(Math.max(0, pm25) * 10) / 10;
  for (const [bLo, bHi, iLo, iHi] of PM25_BREAKPOINTS_2024) {
    if (c <= bHi) {
      return Math.round(((iHi - iLo) / (bHi - bLo)) * (c - bLo) + iLo);
    }
  }
  return 500;
}

export function getAqiMeta(aqi) {
  if (aqi == null || !Number.isFinite(aqi)) return { label: 'Unknown', color: '#94a3b8', level: 0 };
  if (aqi <= 50) return { label: 'Clean', color: '#4ade80', level: 1 };
  if (aqi <= 100) return { label: 'Moderate', color: '#facc15', level: 2 };
  if (aqi <= 150) return { label: 'Sensitive', color: '#fb923c', level: 3 };
  if (aqi <= 200) return { label: 'Unhealthy', color: '#f87171', level: 4 };
  return { label: 'Hazardous', color: '#c084fc', level: 4 };
}

export function getUvMeta(uv) {
  const v = Math.max(0, uv ?? 0);
  if (v < 3) return { label: 'Low', color: '#4ade80', level: 1 };
  if (v < 6) return { label: 'Moderate', color: '#facc15', level: 2 };
  if (v < 8) return { label: 'High', color: '#fb923c', level: 3 };
  if (v < 11) return { label: 'Very High', color: '#f87171', level: 4 };
  return { label: 'Extreme', color: '#c084fc', level: 4 };
}

export function getHumidityComfort(rh, dewPointC) {
  if (dewPointC >= 21 || rh >= 82) return 'Muggy';
  if (dewPointC >= 16 || rh >= 65) return 'Humid';
  if (rh <= 30) return 'Dry';
  return 'Crisp';
}

export function buildAtmosphericWhisper({ profile, current, wetBulb, aqi, unit = 'C', nextPrecipHour }) {
  if (profile.isHail) {
    return 'Icy hail or freezing rain — protect your screen and watch for slick footing.';
  }
  if (profile.isStorm) {
    return 'Active thunderstorm overhead — stay clear of open roads and brace for strong gusts.';
  }
  if (profile.isSnow) {
    return current.temperature_2m <= -10
      ? 'Bitter dry powder — layer up tightly and watch for slick ice.'
      : 'Crisp snowfall — coat and scarf weather across the streets.';
  }
  if (profile.isRain) {
    return current.precipitation >= 6
      ? 'Steady downpour right now — umbrella essential, puddles building fast.'
      : 'Light rain passing through — grab an umbrella before heading out.';
  }
  if (profile.isFog) {
    return 'Low misty visibility wrapping the skyline — take it slow outside.';
  }
  if (aqi >= 150) {
    return `Heavy haze in the air (AQI ${Math.round(aqi)}) — consider a mask outdoors.`;
  }
  if (wetBulb >= 28 || current.temperature_2m >= 38) {
    const wbVal = unit === 'F' ? `${Math.round((wetBulb * 9) / 5 + 32)}°F` : `${Math.round(wetBulb)}°C`;
    return `Intense heat stress (wet-bulb ${wbVal}) — stay hydrated and seek shade.`;
  }
  if (profile.isWindy) {
    const rawWind = Number(current.wind_gusts_10m ?? current.wind_speed_10m ?? 0);
    const windStr = unit === 'F' ? `${Math.round(rawWind * 0.621371)} mph` : `${Math.round(rawWind)} km/h`;
    return `Strong gusts sweeping through at ${windStr} — hold onto your hat.`;
  }
  if (profile.isAurora) {
    return 'Clear high-latitude sky — watch the horizon for dancing aurora ribbons.';
  }
  if (nextPrecipHour) {
    return `${profile.label} for now — showers likely starting around ${nextPrecipHour}.`;
  }
  if (profile.isGoldenHour) {
    return 'Warm golden light across the skyline — prime hour for a walk.';
  }
  if (profile.isNight) {
    return current.cloud_cover < 30 ? 'Calm, clear night sky with crisp visibility.' : 'Quiet night under soft cloud cover.';
  }
  if (current.uv_index >= 8) {
    return `Bright sun with very high UV (${Math.round(current.uv_index)}) — sunglasses and sunscreen advised.`;
  }
  return profile.isOvercast
    ? 'Soft diffused daylight — easy, comfortable walking weather.'
    : 'Clear air and steady light — great conditions to head outside.';
}
