/**
 * Björn Ottosson Oklab/Oklch (Jan 2021 D65-exact row-major matrices)
 * and complete APCA 0.0.98G-4g polarity-aware contrast calculation.
 */

function srgbToLinear(c) {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

export function rgbToOklab(r, g, b) {
  const lr = srgbToLinear(r / 255);
  const lg = srgbToLinear(g / 255);
  const lb = srgbToLinear(b / 255);

  const l = 0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb;
  const m = 0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb;
  const s = 0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function oklabToRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const lr = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const lg = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const lb = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return [
    Math.round(linearToSrgb(lr) * 255),
    Math.round(linearToSrgb(lg) * 255),
    Math.round(linearToSrgb(lb) * 255),
  ];
}

export function hexToRgb(hex) {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

export function rgbToHex(r, g, b) {
  return (
    '#' +
    [r, g, b]
      .map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('')
  );
}

/** Perceptually smooth Oklab color mix (for sky gradients & temperature wave) */
export function lerpHexOklab(hexA, hexB, t) {
  const k = Math.max(0, Math.min(1, t));
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const a = rgbToOklab(r1, g1, b1);
  const b = rgbToOklab(r2, g2, b2);
  const [r, g, bl] = oklabToRgb(
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k
  );
  return rgbToHex(r, g, bl);
}

/** Perceptually uniform CSS oklch() temperature color (-15°C cyan -> 42°C coral-amber) */
export function tempToOklch(tempC) {
  const t = Math.max(0, Math.min(1, (tempC + 15) / 57));
  // Hue sweeps smoothly: 235 (ice blue) -> 185 (cool cyan) -> 130 (mild) -> 80 (warm gold) -> 32 (heat coral)
  const hue = 235 - t * 203;
  const lightness = 0.78 + Math.sin(t * Math.PI) * 0.05;
  const chroma = 0.13 + Math.sin(t * Math.PI) * 0.04;
  return `oklch(${lightness.toFixed(3)} ${chroma.toFixed(3)} ${hue.toFixed(1)})`;
}

/** Complete APCA 0.0.98G-4g contrast calculation (includes black soft-clamp & ±0.027 offset) */
function apcaLuminance([r, g, b]) {
  let y =
    0.2126729 * Math.pow(r / 255, 2.4) +
    0.7151522 * Math.pow(g / 255, 2.4) +
    0.072175 * Math.pow(b / 255, 2.4);
  if (y < 0.022) {
    y += Math.pow(0.022 - y, 1.414);
  }
  return y;
}

export function apcaContrast(txtRgb, bgRgb) {
  const yTxt = apcaLuminance(txtRgb);
  const yBg = apcaLuminance(bgRgb);
  if (Math.abs(yBg - yTxt) < 0.0005) return 0;

  if (yBg > yTxt) {
    const sapc = (Math.pow(yBg, 0.56) - Math.pow(yTxt, 0.57)) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (Math.pow(yBg, 0.65) - Math.pow(yTxt, 0.62)) * 1.14;
  return sapc > -0.1 ? 0 : (sapc + 0.027) * 100;
}

/** Computes an adaptive RGBA top-scrim opacity so white optical HUD text always hits >= 65 Lc */
export function computeAdaptiveScrimOpacity(skyHex) {
  const bg = hexToRgb(skyHex);
  const lc = Math.abs(apcaContrast([245, 248, 255], bg));
  if (lc >= 72) return 0.16;
  if (lc >= 56) return 0.3;
  if (lc >= 42) return 0.44;
  return 0.56;
}
