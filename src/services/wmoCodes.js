/**
 * Maps Open-Meteo WMO weather codes (0-99) + temperature + wind + AQI + solar phase
 * to Nowcast 2026's 12 Google Flow character clips, live 3D atmosphere parameters,
 * procedural audio profiles, and Beat 5 street gameplay modes.
 */

export const CHARACTER_CLIPS = {
  intro: '/character/scene1_window_break.mp4',
  rain: '/character/scene2_rain_umbrella.mp4',
  storm: '/character/scene3_storm_brace.mp4',
  snow: '/character/scene4_snow_walk.mp4',
  lantern: '/character/scene5_fog_lantern.mp4',
  wave: '/character/scene6_skid_wave.mp4',
  sunny: '/character/scene7_sunny_jog.mp4',
  gameRun: '/character/scene8_game_run.mp4',
  heatwave: '/character/scene9_heatwave.mp4',
  windy: '/character/scene10_windy_gale.mp4',
  sunsetChill: '/character/scene11_sunset_chill.mp4',
  dust: '/character/scene12_dust_haze.mp4',
};

// Clip-specific matte & playback metadata derived from our 12-clip binary & visual QA audit
export const CLIP_META = {
  [CHARACTER_CLIPS.intro]: { floorCrop: 0.885, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.rain]: { floorCrop: 0.895, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.storm]: { floorCrop: 0.93, hasGlowFeather: false, isFlashSync: true, isLoop: false },
  [CHARACTER_CLIPS.snow]: { floorCrop: 0.895, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.lantern]: { floorCrop: 0.96, hasGlowFeather: true, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.wave]: { floorCrop: 0.95, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.sunny]: { floorCrop: 0.95, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.gameRun]: { floorCrop: 0.925, hasGlowFeather: false, isFlashSync: false, isLoop: true, loopEnd: 3.542 },
  [CHARACTER_CLIPS.heatwave]: { floorCrop: 0.99, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.windy]: { floorCrop: 0.99, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.sunsetChill]: { floorCrop: 0.99, hasGlowFeather: false, isFlashSync: false, isLoop: false },
  [CHARACTER_CLIPS.dust]: { floorCrop: 0.99, hasGlowFeather: false, isFlashSync: false, isLoop: false },
};

const WMO_LABELS = {
  0: 'Clear Sky',
  1: 'Mainly Clear',
  2: 'Partly Cloudy',
  3: 'Overcast',
  45: 'Fog',
  48: 'Rime Fog',
  51: 'Light Drizzle',
  53: 'Drizzle',
  55: 'Dense Drizzle',
  56: 'Freezing Drizzle',
  57: 'Heavy Freezing Drizzle',
  61: 'Light Rain',
  63: 'Rain',
  65: 'Heavy Rain',
  66: 'Freezing Rain',
  67: 'Heavy Freezing Rain',
  71: 'Light Snow',
  73: 'Snowfall',
  75: 'Heavy Snow',
  77: 'Snow Grains',
  80: 'Rain Showers',
  81: 'Heavy Showers',
  82: 'Violent Showers',
  85: 'Snow Showers',
  86: 'Heavy Snow Showers',
  95: 'Thunderstorm',
  96: 'Thunderstorm & Hail',
  99: 'Severe Thunderstorm',
};

export function getWmoLabel(code) {
  return WMO_LABELS[code] ?? 'Clear Sky';
}

export function resolveWeatherProfile({
  weatherCode = 0,
  isDay = 1,
  temperature = 25,
  windSpeed = 10,
  precipitation = 0,
  usAqi = 30,
  cloudCover = 20,
  solarAltitudeDeg = 35,
  latitude = 13.08,
} = {}) {
  const isStorm = weatherCode === 95 || weatherCode === 96 || weatherCode === 99;
  const isSnow =
    (weatherCode >= 71 && weatherCode <= 77) || weatherCode === 85 || weatherCode === 86;
  const isRain =
    (weatherCode >= 51 && weatherCode <= 67) || (weatherCode >= 80 && weatherCode <= 82);
  const isFog = weatherCode === 45 || weatherCode === 48;
  const isNight = !isDay || solarAltitudeDeg < -3;
  const isGoldenHour = isDay && solarAltitudeDeg >= -2 && solarAltitudeDeg <= 10;
  const isOvercast = weatherCode === 2 || weatherCode === 3;
  const isDustHaze = usAqi >= 150 && !isRain && !isStorm && !isSnow;
  const isHeatwave = isDay && temperature >= 37 && !isRain && !isStorm;
  const isWindy = windSpeed >= 32;
  const isSunshower = isRain && isDay && solarAltitudeDeg > 0 && solarAltitudeDeg < 42 && cloudCover < 85;
  const isAurora = isNight && Math.abs(latitude) >= 58 && !isStorm && !isRain && !isFog && cloudCover < 65;

  // Exact 10-priority scene selector covering 100% of API responses
  let category = 'clear';
  let clip = CHARACTER_CLIPS.sunny;
  let gameMode = {
    id: 'sunbeam',
    title: 'Wind & Sunbeam Glide',
    objective: 'Catch glowing sunbeams & wind-boost rings',
    collectible: 'sunbeam',
    friction: 12.0,
  };

  if (isStorm) {
    category = 'storm';
    clip = CHARACTER_CLIPS.storm;
    gameMode = {
      id: 'storm',
      title: 'Storm Runner',
      objective: 'Dash to lantern safe zones & dodge lightning rings',
      collectible: 'lantern',
      friction: 10.0,
    };
  } else if (isSnow) {
    category = 'snow';
    clip = CHARACTER_CLIPS.snow;
    gameMode = {
      id: 'snow',
      title: 'Snowfall Catch',
      objective: 'Catch golden snowflakes across the icy street',
      collectible: 'snowflake',
      friction: 2.0,
    };
  } else if (isRain) {
    category = 'rain';
    clip = CHARACTER_CLIPS.rain;
    gameMode = {
      id: 'rain',
      title: 'Puddle & Raindrop Dash',
      objective: 'Jump puddles & collect glowing raindrops',
      collectible: 'raindrop',
      friction: 9.5,
    };
  } else if (isFog) {
    category = 'fog';
    clip = CHARACTER_CLIPS.lantern;
    gameMode = {
      id: 'fog',
      title: 'Lantern Guide',
      objective: 'Follow the mist & light glowing streetlamps',
      collectible: 'lantern',
      friction: 11.0,
    };
  } else if (isDustHaze) {
    category = 'dust';
    clip = CHARACTER_CLIPS.dust;
    gameMode = {
      id: 'dust',
      title: 'Haze Runner',
      objective: 'Collect clean-air beacons down the avenue',
      collectible: 'sunbeam',
      friction: 11.5,
    };
  } else if (isHeatwave) {
    category = 'heatwave';
    clip = CHARACTER_CLIPS.heatwave;
    gameMode = {
      id: 'heatwave',
      title: 'Cool Breeze Dash',
      objective: 'Catch cooling mist orbs along the road',
      collectible: 'raindrop',
      friction: 12.0,
    };
  } else if (isWindy) {
    category = 'windy';
    clip = CHARACTER_CLIPS.windy;
    gameMode = {
      id: 'windy',
      title: 'Gale Strider',
      objective: 'Ride the gusts & grab drifting wind rings',
      collectible: 'leaf',
      friction: 11.5,
    };
  } else if (isNight) {
    category = 'night';
    clip = CHARACTER_CLIPS.lantern;
    gameMode = {
      id: 'night',
      title: 'Firefly Chase',
      objective: 'Catch glowing fireflies under the night sky',
      collectible: 'firefly',
      friction: 12.0,
    };
  } else if (isGoldenHour || isOvercast) {
    category = isGoldenHour ? 'golden' : 'cloudy';
    clip = CHARACTER_CLIPS.sunsetChill;
    gameMode = {
      id: isGoldenHour ? 'golden' : 'cloudy',
      title: isGoldenHour ? 'Golden Hour Stroll' : 'Horizon Drift',
      objective: isGoldenHour ? 'Collect warm sunset embers on the avenue' : 'Catch silver breeze orbs along the street',
      collectible: isGoldenHour ? 'firefly' : 'sunbeam',
      friction: 12.0,
    };
  }

  const rainRateMmHr =
    precipitation > 0
      ? precipitation
      : isStorm
        ? 18
        : isRain
          ? weatherCode === 65 || weatherCode === 82
            ? 14
            : weatherCode === 63 || weatherCode === 81
              ? 6
              : weatherCode >= 51 && weatherCode <= 55
                ? 1.5
                : 3.5
          : 0;

  return {
    category,
    label: isHeatwave && weatherCode <= 1 ? 'Heatwave' : isDustHaze && weatherCode <= 3 ? 'Dust Haze' : getWmoLabel(weatherCode),
    clip,
    gameMode,
    isStorm,
    isSnow,
    isRain,
    isWet: isRain || isStorm,
    isFog,
    isNight,
    isGoldenHour,
    isOvercast,
    isDustHaze,
    isHeatwave,
    isWindy,
    isSunshower,
    isAurora,
    rainRateMmHr,
    snowRate: isSnow ? (weatherCode === 75 || weatherCode === 86 ? 1.0 : weatherCode === 73 ? 0.65 : 0.35) : 0,
    audioDefaults: {
      rain: isStorm ? 0.92 : isRain ? Math.min(0.85, 0.3 + rainRateMmHr * 0.045) : 0,
      wind: Math.min(0.95, 0.1 + windSpeed / 48 + (isStorm ? 0.25 : 0)),
      thunder: isStorm ? 0.85 : 0,
    },
  };
}

export const ATMOSPHERE_PRESETS = [
  { id: 'live', label: 'Live', patch: null },
  {
    id: 'sunny',
    label: 'Clear Noon',
    patch: { weather_code: 0, is_day: 1, temperature_2m: 26, wind_speed_10m: 12, wind_gusts_10m: 18, precipitation: 0, cloud_cover: 8, us_aqi: 22, relative_humidity_2m: 44, visibility: 22000, solarAltOverride: 58, solarAzOverride: 165 },
  },
  {
    id: 'golden',
    label: 'Golden Hour',
    patch: { weather_code: 1, is_day: 1, temperature_2m: 24, wind_speed_10m: 10, wind_gusts_10m: 16, precipitation: 0, cloud_cover: 28, us_aqi: 36, relative_humidity_2m: 54, visibility: 16000, solarAltOverride: 4.5, solarAzOverride: 258 },
  },
  {
    id: 'rain',
    label: 'Monsoon Rain',
    patch: { weather_code: 63, is_day: 1, temperature_2m: 25, wind_speed_10m: 22, wind_gusts_10m: 34, precipitation: 8.5, cloud_cover: 92, us_aqi: 28, relative_humidity_2m: 89, visibility: 6500, solarAltOverride: 32, solarAzOverride: 195 },
  },
  {
    id: 'storm',
    label: 'Thunderstorm',
    patch: { weather_code: 95, is_day: 0, temperature_2m: 23, wind_speed_10m: 38, wind_gusts_10m: 62, precipitation: 22, cloud_cover: 100, us_aqi: 32, relative_humidity_2m: 94, visibility: 3200, solarAltOverride: -8, solarAzOverride: 270 },
  },
  {
    id: 'snow',
    label: 'Snowfall',
    patch: { weather_code: 73, is_day: 1, temperature_2m: -4, wind_speed_10m: 14, wind_gusts_10m: 24, precipitation: 3.2, cloud_cover: 88, us_aqi: 18, relative_humidity_2m: 84, visibility: 2800, solarAltOverride: 18, solarAzOverride: 160 },
  },
  {
    id: 'fog',
    label: 'Misty Fog',
    patch: { weather_code: 45, is_day: 1, temperature_2m: 14, wind_speed_10m: 6, wind_gusts_10m: 10, precipitation: 0, cloud_cover: 95, us_aqi: 68, relative_humidity_2m: 97, visibility: 650, solarAltOverride: 9, solarAzOverride: 120 },
  },
  {
    id: 'heat',
    label: 'Heatwave',
    patch: { weather_code: 0, is_day: 1, temperature_2m: 41, wind_speed_10m: 11, wind_gusts_10m: 18, precipitation: 0, cloud_cover: 5, us_aqi: 95, relative_humidity_2m: 26, visibility: 11000, solarAltOverride: 68, solarAzOverride: 180 },
  },
  {
    id: 'windy',
    label: 'Autumn Gale',
    patch: { weather_code: 2, is_day: 1, temperature_2m: 16, wind_speed_10m: 42, wind_gusts_10m: 66, precipitation: 0, cloud_cover: 52, us_aqi: 24, relative_humidity_2m: 55, visibility: 18000, solarAltOverride: 24, solarAzOverride: 235 },
  },
  {
    id: 'dust',
    label: 'Dust Haze',
    patch: { weather_code: 3, is_day: 1, temperature_2m: 34, wind_speed_10m: 26, wind_gusts_10m: 42, precipitation: 0, cloud_cover: 40, us_aqi: 186, pm2_5: 105, aerosol_optical_depth: 1.1, relative_humidity_2m: 24, visibility: 2200, solarAltOverride: 28, solarAzOverride: 220 },
  },
  {
    id: 'aurora',
    label: 'Aurora Night',
    patch: { weather_code: 0, is_day: 0, temperature_2m: -6, wind_speed_10m: 8, wind_gusts_10m: 14, precipitation: 0, cloud_cover: 8, us_aqi: 12, relative_humidity_2m: 68, visibility: 25000, solarAltOverride: -28, solarAzOverride: 350, forceAurora: true },
  },
];
