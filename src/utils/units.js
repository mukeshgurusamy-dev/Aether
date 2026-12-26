export function formatTemp(celsius, unit = 'C', withSymbol = false) {
  if (celsius == null || Number.isNaN(celsius)) return '--';
  const val = unit === 'F' ? celsius * 1.8 + 32 : celsius;
  const rounded = Math.round(val);
  return withSymbol ? `${rounded}°${unit}` : `${rounded}°`;
}

export function formatWind(kmh, unit = 'C') {
  if (kmh == null || Number.isNaN(kmh)) return '--';
  if (unit === 'F') {
    return `${Math.round(kmh * 0.621371)} mph`;
  }
  return `${Math.round(kmh)} km/h`;
}

export function formatVisibility(meters, unit = 'C') {
  if (meters == null || Number.isNaN(meters)) return '--';
  const km = meters / 1000;
  if (unit === 'F') {
    const mi = km * 0.621371;
    if (mi >= 15) return '15+ mi';
    return mi >= 10 ? `${Math.round(mi)} mi` : `${mi.toFixed(1)} mi`;
  }
  if (km >= 24) return '24+ km';
  return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
}

export function formatPressure(hpa) {
  if (hpa == null || Number.isNaN(hpa)) return '--';
  return `${Math.round(hpa)} hPa`;
}

export function degToCompass(deg) {
  if (!Number.isFinite(deg)) return 'N';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return dirs[idx];
}

export function tempValue(celsius, unit = 'C') {
  if (!Number.isFinite(celsius)) return 0;
  return unit === 'F' ? celsius * 1.8 + 32 : celsius;
}
