/**
 * Keyless Open-Meteo API client: Geocoding autocomplete, Forecast (current + 24h + 7d),
 * Air Quality (US AQI, PM2.5, UV, Copernicus CAMS aerosol_optical_depth),
 * with AbortController support and a 5-minute in-memory cache.
 */

const CACHE_TTL_MS = 5 * 60 * 1000;
const weatherCache = new Map();

export const DEFAULT_CITY = {
  id: 'chennai-in',
  name: 'Chennai',
  admin1: 'Tamil Nadu',
  country: 'India',
  country_code: 'IN',
  latitude: 13.0827,
  longitude: 80.2707,
  timezone: 'Asia/Kolkata',
};

export const SUGGESTED_CITIES = [
  DEFAULT_CITY,
  {
    id: 'moscow-ru',
    name: 'Moscow',
    admin1: 'Moscow',
    country: 'Russia',
    country_code: 'RU',
    latitude: 55.7558,
    longitude: 37.6173,
    timezone: 'Europe/Moscow',
  },
  {
    id: 'tokyo-jp',
    name: 'Tokyo',
    admin1: 'Tokyo',
    country: 'Japan',
    country_code: 'JP',
    latitude: 35.6762,
    longitude: 139.6503,
    timezone: 'Asia/Tokyo',
  },
  {
    id: 'london-gb',
    name: 'London',
    admin1: 'England',
    country: 'United Kingdom',
    country_code: 'GB',
    latitude: 51.5072,
    longitude: -0.1276,
    timezone: 'Europe/London',
  },
  {
    id: 'new-york-us',
    name: 'New York',
    admin1: 'New York',
    country: 'United States',
    country_code: 'US',
    latitude: 40.7128,
    longitude: -74.006,
    timezone: 'America/New_York',
  },
  {
    id: 'reykjavik-is',
    name: 'Reykjavik',
    admin1: 'Capital Region',
    country: 'Iceland',
    country_code: 'IS',
    latitude: 64.1466,
    longitude: -21.9426,
    timezone: 'Atlantic/Reykjavik',
  },
  {
    id: 'dubai-ae',
    name: 'Dubai',
    admin1: 'Dubai',
    country: 'United Arab Emirates',
    country_code: 'AE',
    latitude: 25.2048,
    longitude: 55.2708,
    timezone: 'Asia/Dubai',
  },
  {
    id: 'paris-fr',
    name: 'Paris',
    admin1: 'Île-de-France',
    country: 'France',
    country_code: 'FR',
    latitude: 48.8566,
    longitude: 2.3522,
    timezone: 'Europe/Paris',
  },
];

async function fetchWithTimeout(url, { signal, headers } = {}, timeoutMs = 10000) {
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  if (signal) {
    if (signal.aborted) ctrl.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: ctrl.signal, headers });
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onAbort);
  }
}

export async function searchCities(query, { signal } = {}) {
  const q = (query || '').trim().slice(0, 80);
  if (q.length < 2) return SUGGESTED_CITIES;

  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    q
  )}&count=8&language=en&format=json`;

  const res = await fetchWithTimeout(url, { signal });
  if (!res.ok) throw new Error('City search unavailable');
  const data = await res.json();
  if (!data.results || !Array.isArray(data.results)) return [];

  return data.results
    .filter(
      (r) =>
        r &&
        typeof r.name === 'string' &&
        r.name.trim().length > 0 &&
        Number.isFinite(r.latitude) &&
        Number.isFinite(r.longitude)
    )
    .map((r) => ({
      id: `${r.id || `${r.latitude.toFixed(3)}-${r.longitude.toFixed(3)}`}`,
      name: r.name,
      admin1: r.admin1 || '',
      country: r.country || '',
      country_code: r.country_code || '',
      latitude: r.latitude,
      longitude: r.longitude,
      timezone: r.timezone || 'UTC',
    }));
}

export async function reverseLookupCity(lat, lng, { signal } = {}) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    return DEFAULT_CITY;
  }

  const localTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const gpsId = `gps-${lat.toFixed(3)}-${lng.toFixed(3)}`;

  // Tier 0: Local proximity cache (~1.5 km) — 0ms, 0 network calls for repeat visits in same area
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('aether_current_location_v1') : null;
    if (raw) {
      const saved = JSON.parse(raw);
      if (
        saved &&
        typeof saved.name === 'string' &&
        saved.name.trim() &&
        saved.name !== 'Your Location' &&
        Number.isFinite(saved.latitude) &&
        Number.isFinite(saved.longitude) &&
        Math.abs(saved.latitude - lat) < 0.015 &&
        Math.abs(saved.longitude - lng) < 0.015
      ) {
        return {
          ...saved,
          id: gpsId,
          latitude: lat,
          longitude: lng,
          timezone: saved.timezone || localTz,
          isCurrentLocation: true,
        };
      }
    }
  } catch {
    // ignore storage errors
  }

  // Tier 1: BigDataCloud Free Client-Side Reverse Geocoding (CORS-native, no API key, scales per device)
  try {
    const bdcParams = new URLSearchParams({
      latitude: String(lat),
      longitude: String(lng),
      localityLanguage: 'en',
    });
    const bdcRes = await fetchWithTimeout(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?${bdcParams.toString()}`,
      { signal, headers: { Accept: 'application/json' } },
      6000
    );
    if (bdcRes.ok) {
      const data = await bdcRes.json();
      const name =
        (data.city || '').trim() ||
        (data.locality || '').trim() ||
        (data.principalSubdivision || '').trim();
      if (name) {
        return {
          id: gpsId,
          name,
          admin1: (data.principalSubdivision || '').trim(),
          country: (data.countryName || '').trim(),
          country_code: (data.countryCode || '').trim().toUpperCase(),
          latitude: lat,
          longitude: lng,
          timezone: localTz,
          isCurrentLocation: true,
        };
      }
    }
  } catch (err) {
    if (err?.name === 'AbortError' && signal?.aborted) throw err;
  }

  // Tier 2: OpenStreetMap Nominatim backup (only called if BigDataCloud is unreachable)
  try {
    const params = new URLSearchParams({
      lat: String(lat),
      lon: String(lng),
      format: 'jsonv2',
      zoom: '10',
    });
    const url = `https://nominatim.openstreetmap.org/reverse?${params.toString()}`;
    const res = await fetchWithTimeout(
      url,
      { signal, headers: { Accept: 'application/json' } },
      6000
    );
    if (!res.ok) throw new Error('Reverse geocode failed');
    const data = await res.json();
    const addr = data.address || {};
    const name = addr.city || addr.town || addr.village || addr.state_district || addr.state || 'Your Location';
    return {
      id: gpsId,
      name,
      admin1: addr.state || '',
      country: addr.country || '',
      country_code: (addr.country_code || '').toUpperCase(),
      latitude: lat,
      longitude: lng,
      timezone: localTz,
      isCurrentLocation: true,
    };
  } catch {
    // Tier 3: Guaranteed graceful fallback so Open-Meteo live weather still loads cleanly
    return {
      id: gpsId,
      name: 'Your Location',
      admin1: '',
      country: '',
      country_code: '',
      latitude: lat,
      longitude: lng,
      timezone: localTz,
      isCurrentLocation: true,
    };
  }
}

export async function fetchCityWeather(city, { signal, forceRefresh = false } = {}) {
  const lat = Number(city?.latitude);
  const lng = Number(city?.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < -90 || lat > 90 || lng < -180 || lng > 180) {
    throw new Error('Invalid city coordinates');
  }
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const cached = weatherCache.get(key);
  if (!forceRefresh && cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const forecastParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    timezone: 'auto',
    forecast_days: '7',
    current: [
      'temperature_2m',
      'relative_humidity_2m',
      'apparent_temperature',
      'dew_point_2m',
      'is_day',
      'precipitation',
      'weather_code',
      'cloud_cover',
      'surface_pressure',
      'wind_speed_10m',
      'wind_direction_10m',
      'wind_gusts_10m',
      'visibility',
    ].join(','),
    hourly: [
      'temperature_2m',
      'relative_humidity_2m',
      'apparent_temperature',
      'dew_point_2m',
      'precipitation_probability',
      'precipitation',
      'weather_code',
      'cloud_cover',
      'visibility',
      'surface_pressure',
      'wind_speed_10m',
      'wind_direction_10m',
      'wind_gusts_10m',
      'uv_index',
      'is_day',
    ].join(','),
    daily: [
      'weather_code',
      'temperature_2m_max',
      'temperature_2m_min',
      'sunrise',
      'sunset',
      'uv_index_max',
      'precipitation_sum',
      'precipitation_probability_max',
      'wind_speed_10m_max',
    ].join(','),
  });

  const aqiParams = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lng),
    timezone: 'auto',
    current: ['us_aqi', 'pm2_5', 'pm10', 'uv_index', 'aerosol_optical_depth'].join(','),
    hourly: ['us_aqi', 'pm2_5', 'aerosol_optical_depth'].join(','),
    forecast_days: '2',
  });

  const forecastUrl = `https://api.open-meteo.com/v1/forecast?${forecastParams.toString()}`;
  const aqiUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?${aqiParams.toString()}`;

  const [forecastRes, aqiRes] = await Promise.all([
    fetchWithTimeout(forecastUrl, { signal }),
    fetchWithTimeout(aqiUrl, { signal }).catch(() => null),
  ]);

  if (!forecastRes.ok) {
    throw new Error(`Weather API error (${forecastRes.status})`);
  }

  const forecast = await forecastRes.json();
  let aqi = null;
  if (aqiRes && aqiRes.ok) {
    try {
      aqi = await aqiRes.json();
    } catch {
      aqi = null;
    }
  }

  // Align the next 24 hourly slices starting from the city's current hour
  const curTimePrefix = (forecast.current?.time || '').slice(0, 13);
  const hourlyTimes = forecast.hourly?.time || [];
  let startIdx = hourlyTimes.findIndex((t) => t.slice(0, 13) === curTimePrefix);
  if (startIdx < 0) startIdx = 0;

  const aqiTimes = aqi?.hourly?.time || [];
  const aqiIdxByHour = new Map();
  for (let k = 0; k < aqiTimes.length; k++) {
    aqiIdxByHour.set(aqiTimes[k].slice(0, 13), k);
  }

  const next24Hours = [];
  for (let i = startIdx; i < Math.min(startIdx + 24, hourlyTimes.length); i++) {
    const aqiIdx = aqiIdxByHour.get(hourlyTimes[i].slice(0, 13));
    next24Hours.push({
      index: i - startIdx,
      time: hourlyTimes[i],
      temperature_2m: forecast.hourly?.temperature_2m?.[i] ?? forecast.current?.temperature_2m ?? 22,
      apparent_temperature: forecast.hourly?.apparent_temperature?.[i] ?? forecast.current?.apparent_temperature ?? 22,
      relative_humidity_2m: forecast.hourly?.relative_humidity_2m?.[i] ?? forecast.current?.relative_humidity_2m ?? 55,
      dew_point_2m: forecast.hourly?.dew_point_2m?.[i] ?? forecast.current?.dew_point_2m ?? 14,
      precipitation_probability: forecast.hourly?.precipitation_probability?.[i] ?? 0,
      precipitation: forecast.hourly?.precipitation?.[i] ?? 0,
      weather_code: forecast.hourly?.weather_code?.[i] ?? forecast.current?.weather_code ?? 0,
      cloud_cover: forecast.hourly?.cloud_cover?.[i] ?? forecast.current?.cloud_cover ?? 20,
      visibility: forecast.hourly?.visibility?.[i] ?? forecast.current?.visibility ?? 15000,
      surface_pressure: forecast.hourly?.surface_pressure?.[i] ?? forecast.current?.surface_pressure ?? 1013.25,
      wind_speed_10m: forecast.hourly?.wind_speed_10m?.[i] ?? forecast.current?.wind_speed_10m ?? 8,
      wind_direction_10m: forecast.hourly?.wind_direction_10m?.[i] ?? forecast.current?.wind_direction_10m ?? 180,
      wind_gusts_10m: forecast.hourly?.wind_gusts_10m?.[i] ?? forecast.current?.wind_gusts_10m ?? 12,
      uv_index: forecast.hourly?.uv_index?.[i] ?? 0,
      is_day: forecast.hourly?.is_day?.[i] ?? forecast.current?.is_day ?? 1,
      us_aqi: (aqiIdx !== undefined ? aqi?.hourly?.us_aqi?.[aqiIdx] : null) ?? aqi?.current?.us_aqi ?? null,
      pm2_5: (aqiIdx !== undefined ? aqi?.hourly?.pm2_5?.[aqiIdx] : null) ?? aqi?.current?.pm2_5 ?? null,
      aerosol_optical_depth:
        (aqiIdx !== undefined ? aqi?.hourly?.aerosol_optical_depth?.[aqiIdx] : null) ??
        aqi?.current?.aerosol_optical_depth ??
        null,
    });
  }

  const daily = (forecast.daily?.time || []).map((date, i) => ({
    date,
    weather_code: forecast.daily.weather_code?.[i] ?? 0,
    temp_max: forecast.daily.temperature_2m_max?.[i] ?? 25,
    temp_min: forecast.daily.temperature_2m_min?.[i] ?? 18,
    sunrise: forecast.daily.sunrise?.[i] ?? null,
    sunset: forecast.daily.sunset?.[i] ?? null,
    uv_max: forecast.daily.uv_index_max?.[i] ?? 0,
    precipitation_sum: forecast.daily.precipitation_sum?.[i] ?? 0,
    precipitation_prob_max: forecast.daily.precipitation_probability_max?.[i] ?? 0,
    wind_max: forecast.daily.wind_speed_10m_max?.[i] ?? 0,
  }));

  const currentMerged = {
    ...forecast.current,
    visibility: forecast.current?.visibility ?? next24Hours[0]?.visibility ?? 15000,
    uv_index: aqi?.current?.uv_index ?? next24Hours[0]?.uv_index ?? 0,
    us_aqi: aqi?.current?.us_aqi ?? null,
    pm2_5: aqi?.current?.pm2_5 ?? null,
    pm10: aqi?.current?.pm10 ?? null,
    aerosol_optical_depth: aqi?.current?.aerosol_optical_depth ?? null,
    precipitation_probability: next24Hours[0]?.precipitation_probability ?? 0,
  };

  const payload = {
    city: {
      ...city,
      timezone: forecast.timezone || city.timezone || 'UTC',
      utcOffsetSeconds: forecast.utc_offset_seconds ?? 0,
    },
    current: currentMerged,
    hourly: next24Hours,
    daily,
    fetchedAt: Date.now(),
  };

  if (weatherCache.size >= 50) {
    const oldestKey = weatherCache.keys().next().value;
    if (oldestKey !== undefined) weatherCache.delete(oldestKey);
  }
  weatherCache.set(key, { timestamp: Date.now(), data: payload });
  return payload;
}
