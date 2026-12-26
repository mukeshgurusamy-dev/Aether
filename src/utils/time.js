/**
 * Exact IANA tzdata live city clock, proper English ordinals,
 * relative time offset vs. user's own clock, and solar phase labeling.
 */

export function getOrdinal(day) {
  const n = Number(day);
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1:
      return `${n}st`;
    case 2:
      return `${n}nd`;
    case 3:
      return `${n}rd`;
    default:
      return `${n}th`;
  }
}

export function formatCityClock(date, timezone) {
  const safeTz = timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  try {
    const timeFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
    const partsFmt = new Intl.DateTimeFormat('en-US', {
      timeZone: safeTz,
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    });

    const tParts = timeFmt.formatToParts(date);
    const get = (type) => tParts.find((p) => p.type === type)?.value ?? '';
    const hour = get('hour');
    const minute = get('minute');
    const second = get('second');
    const dayPeriod = get('dayPeriod').toUpperCase();

    const dParts = partsFmt.formatToParts(date);
    const dGet = (type) => dParts.find((p) => p.type === type)?.value ?? '';
    const weekday = dGet('weekday');
    const month = dGet('month');
    const dayNum = parseInt(dGet('day'), 10);

    return {
      hms: `${hour}:${minute}:${second}`,
      hm: `${hour}:${minute}`,
      ampm: dayPeriod,
      dateLabel: `${weekday}, ${month} ${getOrdinal(dayNum)}`,
    };
  } catch {
    return {
      hms: date.toTimeString().slice(0, 8),
      hm: date.toTimeString().slice(0, 5),
      ampm: date.getHours() >= 12 ? 'PM' : 'AM',
      dateLabel: date.toDateString(),
    };
  }
}

export function formatMiniClock(date, timezone) {
  try {
    const out = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone || 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      hourCycle: 'h23',
    }).format(date);
    return out.startsWith('24:') ? `00:${out.slice(3)}` : out;
  } catch {
    return '--:--';
  }
}

export function formatHourLabel(isoString) {
  if (!isoString) return '';
  const match = isoString.match(/T(\d{2}):(\d{2})/);
  if (!match) return isoString;
  const h = parseInt(match[1], 10) % 24;
  const m = match[2];
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${ampm}`;
}

export function formatShortHour(isoString) {
  if (!isoString) return '';
  const match = isoString.match(/T(\d{2})/);
  if (!match) return '';
  const h = parseInt(match[1], 10) % 24;
  const ampm = h >= 12 ? 'p' : 'a';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${ampm}`;
}

/**
 * Parse an Open-Meteo city-local ISO timestamp ("YYYY-MM-DDTHH:mm") into the exact UTC Date
 * using the city's utcOffsetSeconds, instead of the viewer's browser timezone.
 */
export function parseCityLocalIso(isoString, utcOffsetSeconds = 0) {
  if (!isoString) return new Date();
  if (/[zZ]|[+-]\d{2}:?\d{2}$/.test(isoString)) return new Date(isoString);
  const m = isoString.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return new Date(isoString);
  const [, y, mo, d, h, mi, s = '0'] = m;
  return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - (utcOffsetSeconds || 0) * 1000);
}

export function formatShortDay(isoDate, index) {
  if (index === 0) return 'Today';
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'UTC' }).format(dt);
}

/** Compute relative offset between a city's IANA timezone and the user's local clock */
export function getRelativeTimeDelta(date, cityTimezone) {
  if (!cityTimezone) return '';
  try {
    const parseInTz = (tz) => {
      const f = new Intl.DateTimeFormat('en-US', {
        timeZone: tz,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      });
      const p = f.formatToParts(date);
      const g = (t) => parseInt(p.find((x) => x.type === t)?.value ?? '0', 10);
      const h = g('hour') === 24 ? 0 : g('hour');
      return Date.UTC(g('year'), g('month') - 1, g('day'), h, g('minute'));
    };

    const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const diffMin = Math.round((parseInTz(cityTimezone) - parseInTz(userTz)) / 60000);
    if (Math.abs(diffMin) < 2) return 'Same time as you';
    const abs = Math.abs(diffMin);
    const hrs = Math.floor(abs / 60);
    const mins = abs % 60;
    const span = hrs > 0 ? (mins > 0 ? `${hrs}h ${mins}m` : `${hrs}h`) : `${mins}m`;
    return diffMin > 0 ? `${span} ahead of you` : `${span} behind you`;
  } catch {
    return '';
  }
}

export function getSolarPhase(solarAltDeg, isMorning = true) {
  if (solarAltDeg <= -18) return 'Astronomical Night';
  if (solarAltDeg <= -12) return 'Deep Twilight';
  if (solarAltDeg <= -6) return isMorning ? 'Dawn Blue Hour' : 'Dusk Blue Hour';
  if (solarAltDeg <= 0) return isMorning ? 'Civil Dawn' : 'Civil Dusk';
  if (solarAltDeg <= 8) return isMorning ? 'Early Golden Hour' : 'Golden Hour';
  if (solarAltDeg <= 22) return isMorning ? 'Morning Light' : 'Late Afternoon';
  if (solarAltDeg <= 45) return isMorning ? 'Bright Morning' : 'Afternoon Sun';
  return 'High Noon';
}

export function formatCoord(lat, lng) {
  const latStr = `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}`;
  const lngStr = `${Math.abs(lng).toFixed(2)}°${lng >= 0 ? 'E' : 'W'}`;
  return `${latStr} ${lngStr}`;
}

export function countryCodeToFlag(code) {
  if (!code || code.length !== 2) return '🌍';
  const upper = code.toUpperCase();
  return String.fromCodePoint(...[...upper].map((c) => 127397 + c.charCodeAt(0)));
}
