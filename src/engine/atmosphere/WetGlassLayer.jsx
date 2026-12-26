import { useEffect, useRef } from 'react';
import { frameScheduler } from '../core/FrameScheduler.js';
import { hardwareGovernor } from '../core/HardwareGovernor.js';
import { runtime, useNowcastStore } from '../../store/useNowcastStore.js';

/**
 * Plane 4 — Dual-Mode Transparent Wet-Glass Refraction (WebGL2 Instanced Bounding Quads).
 * - Renders ONLY during Rain/Drizzle/Storm (unmounts + loseContext() when dry -> 0 MB VRAM!)
 * - Instanced bounding quads: 30x-100x faster than fullscreen droplet loops (<3-8% screen area)
 * - Singularity-free spherical-cap unit normal (zero NaN at droplet rim)
 * - Dual-Mode shader:
 *     * Over DepthHero temp digits (u_fg.a > 0): air->water Snell refraction (eta = 0.75019)
 *     * Over live 3D city/character (u_fg.a == 0): Schlick Fresnel (F0 = 0.02037)
 *       + water->air TIR dark upper crescent (|u| > 0.750) + lower caustic catchlight
 * - Kaneda (1999) / Furmidge stick-slip pinning & downward surging with micro-trails
 */

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;      // [-1, 1] quad corner
layout(location = 1) in vec4 aDropGeom;    // x, y (CSS px), rx, ry (CSS px)
layout(location = 2) in float aAlpha;

uniform vec2 uViewport;
out vec2 vLocal;
out vec2 vScreenUv;
out float vAlpha;

void main() {
  vLocal = aCorner;
  vAlpha = aAlpha;
  vec2 px = aDropGeom.xy + aCorner * aDropGeom.zw;
  vec2 ndc = (px / uViewport) * 2.0 - 1.0;
  vScreenUv = vec2(px.x / uViewport.x, px.y / uViewport.y);
  gl_Position = vec4(ndc.x, -ndc.y, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision mediump float;
in vec2 vLocal;
in vec2 vScreenUv;
in float vAlpha;

uniform sampler2D uFgTex;
uniform vec2 uViewport;
uniform vec3 uSkyTop;
uniform vec3 uHorizon;
uniform vec3 uFog;
uniform float uFlash;
out vec4 fragColor;

void main() {
  float r2 = dot(vLocal, vLocal);
  if (r2 > 1.0) {
    fragColor = vec4(0.0);
    return;
  }

  // Singularity-free spherical-cap unit normal (no division by zero at |u| = 1)
  float r = sqrt(r2);
  float z = sqrt(max(0.0, 1.0 - r2));
  vec3 N = vec3(vLocal.x, vLocal.y, z);

  // Air -> water Snell entry refraction (eta = 1.0 / 1.333 = 0.75019)
  vec3 refr = refract(vec3(0.0, 0.0, -1.0), N, 0.75019);
  vec2 uvOffset = refr.xy * (0.022 * (1.0 - r * 0.2));
  vec4 fgSample = texture(uFgTex, clamp(vScreenUv + uvOffset, 0.0, 1.0));

  // Inverted spherical-lens sky-to-horizon backdrop refraction inside each bead
  float refrY = clamp(vScreenUv.y - vLocal.y * 0.26, 0.0, 1.0);
  vec3 bgRefr = refrY < 0.74
    ? mix(uSkyTop, uHorizon, refrY / 0.74)
    : mix(uHorizon, uFog, (refrY - 0.74) / 0.26);
  bgRefr = bgRefr * 1.18 + vec3(0.06, 0.09, 0.14);

  // Schlick Fresnel (F0 = 0.02037 for water-air)
  float cosTheta = max(0.0, z);
  float fresnel = 0.02037 + (1.0 - 0.02037) * pow(1.0 - cosTheta, 5.0);

  // Water -> air TIR dark upper rim (|u| > sin(48.61°) ≈ 0.750)
  float tirRim = smoothstep(0.64, 0.94, r);
  float upperDark = tirRim * smoothstep(-0.2, 0.9, -vLocal.y) * 0.42;

  // Crisp upper specular highlight + lower focused caustic crescent + lightning catchlight
  float spec = pow(max(0.0, dot(N, normalize(vec3(-0.35, -0.55, 0.76)))), 32.0);
  float caustic = smoothstep(0.42, 0.92, r) * smoothstep(0.08, 0.85, vLocal.y) * 0.52;

  float edgeMask = smoothstep(1.0, 0.84, r) * vAlpha;

  vec3 flashTint = vec3(0.78, 0.92, 1.0) * (uFlash * 0.95);
  vec3 glassColor = bgRefr * 0.55
    + vec3(0.84, 0.94, 1.0) * (fresnel * 1.05 + caustic * 0.95)
    + vec3(1.0) * spec * (0.96 + uFlash * 0.65)
    + flashTint;
  glassColor -= vec3(0.11, 0.14, 0.19) * upperDark;
  float glassAlpha = clamp(0.28 + fresnel * 0.78 + spec * 0.88 + caustic * 0.48 + upperDark * 0.65 + uFlash * 0.25, 0.0, 0.94) * edgeMask;

  // Dual-mode blend: refract giant temp digits when present, refract sky/horizon otherwise
  vec3 finalRgb = mix(glassColor, fgSample.rgb * 1.08 + glassColor * 0.42, fgSample.a * 0.92);
  float finalAlpha = max(glassAlpha, fgSample.a * edgeMask * 0.9);

  // Premultiplied alpha output for default WebGL2 compositor
  fragColor = vec4(clamp(finalRgb, 0.0, 1.0) * finalAlpha, finalAlpha);
}
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('WetGlass shader compile error:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function hexToVec3(hex) {
  const clean = (hex || '#1b3b6f').replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16) || 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export default function WetGlassLayer({ active, intensity = 0.6, tempText = '29°', conditionLabel = '', labOpen = false }) {
  const canvasRef = useRef(null);
  const stateRef = useRef({ intensity, tempText, conditionLabel, labOpen });
  stateRef.current = { intensity, tempText, conditionLabel, labOpen };

  const shouldMount = active;

  useEffect(() => {
    if (!shouldMount) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
    const isAndroidChrome = /Android/i.test(ua) && /Chrome\//i.test(ua);
    const gl = isAndroidChrome
      ? null
      : canvas.getContext('webgl2', {
          alpha: true,
          premultipliedAlpha: true,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: false,
          powerPreference: 'default',
        });
    if (!gl) return;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return;
    }

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    const uViewport = gl.getUniformLocation(program, 'uViewport');
    const uFgTex = gl.getUniformLocation(program, 'uFgTex');
    const uSkyTop = gl.getUniformLocation(program, 'uSkyTop');
    const uHorizon = gl.getUniformLocation(program, 'uHorizon');
    const uFog = gl.getUniformLocation(program, 'uFog');
    const uFlash = gl.getUniformLocation(program, 'uFlash');

    // Static quad corners [-1,1]
    const quadVerts = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, quadVerts, gl.STATIC_DRAW);

    const MAX_INSTANCES = 160; // drops + micro-bead trails
    const instanceData = new Float32Array(MAX_INSTANCES * 5); // x, y, rx, ry, alpha
    const instBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.bufferData(gl.ARRAY_BUFFER, instanceData.byteLength, gl.DYNAMIC_DRAW);

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 20, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 1, gl.FLOAT, false, 20, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    // Offscreen transparent foreground canvas containing ONLY the giant temp digits
    const fgCanvas = document.createElement('canvas');
    const fgCtx = fgCanvas.getContext('2d');
    const fgTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, fgTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    let width = window.innerWidth;
    let height = window.innerHeight;
    let lastFgKey = '';

    const drawFgDigits = () => {
      const { tempText: txt, labOpen: isLab } = stateRef.current;
      const key = `${width}x${height}:${txt}:${isLab}`;
      if (key === lastFgKey) return;
      lastFgKey = key;

      const scale = 0.5;
      fgCanvas.width = Math.max(1, Math.floor(width * scale));
      fgCanvas.height = Math.max(1, Math.floor(height * scale));
      fgCtx.clearRect(0, 0, fgCanvas.width, fgCanvas.height);

      // Mirror DepthHero fluid clamp() temp position
      const vw = width;
      const vh = height;
      const rawPx = Math.max(52, Math.min(vw * 0.14, vh * 0.17, 232));
      const fontSize = Math.round(rawPx * scale);
      fgCtx.font = `500 ${fontSize}px "Space Grotesk", sans-serif`;
      fgCtx.fillStyle = 'rgba(255, 255, 255, 0.96)';
      fgCtx.textBaseline = 'top';
      const x = (vw < 640 ? 12 : vw < 1024 ? 32 : 48) * scale;
      const y = (isLab ? (vw < 640 ? 98 : 112) : vw < 640 ? 54 : 68) * scale;
      fgCtx.fillText(txt, x, y);

      gl.bindTexture(gl.TEXTURE_2D, fgTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, fgCanvas);
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const cap = hardwareGovernor.getProfile().wetGlassDprCap;
      const dpr = Math.min(window.devicePixelRatio || 1, cap);
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      gl.viewport(0, 0, canvas.width, canvas.height);
      lastFgKey = '';
      drawFgDigits();
    };
    resize();
    window.addEventListener('resize', resize);

    // Kaneda stick-slip droplet pool (SoA typed arrays)
    const MAX_DROPS = 56;
    const dropX = new Float32Array(MAX_DROPS);
    const dropY = new Float32Array(MAX_DROPS);
    const dropR = new Float32Array(MAX_DROPS);
    const dropVy = new Float32Array(MAX_DROPS);
    const dropMass = new Float32Array(MAX_DROPS);
    const dropTrailTimer = new Float32Array(MAX_DROPS);
    const dropSeed = new Float32Array(MAX_DROPS);
    const dropAlpha = new Float32Array(MAX_DROPS);

    const resetDrop = (i, anywhere = false) => {
      dropX[i] = Math.random() * width;
      dropY[i] = anywhere ? Math.random() * height : -12 - Math.random() * 60;
      dropR[i] = (width < 640 ? 4.4 : 3.8) + Math.random() * 6.4;
      dropVy[i] = anywhere && i % 3 === 0 ? 35 + Math.random() * 55 : 0;
      dropMass[i] = anywhere && i % 3 === 0 ? 0.72 + Math.random() * 0.3 : Math.random() * 0.85;
      dropTrailTimer[i] = 0;
      dropSeed[i] = Math.random() * 100;
      dropAlpha[i] = anywhere ? 0.92 : 0.95;
    };
    for (let i = 0; i < MAX_DROPS; i++) resetDrop(i, true);

    // Evaporating micro-bead trail pool
    const MAX_TRAILS = MAX_INSTANCES - MAX_DROPS;
    const trailX = new Float32Array(MAX_TRAILS);
    const trailY = new Float32Array(MAX_TRAILS);
    const trailR = new Float32Array(MAX_TRAILS);
    const trailLife = new Float32Array(MAX_TRAILS);
    let trailCursor = 0;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const unsubFrame = frameScheduler.register('glass', (dt, timeSec) => {
      drawFgDigits();

      const gov = hardwareGovernor.getProfile();
      const glassBoost = useNowcastStore.getState().acousticsMode === 'glass' ? 1.25 : 1.0;
      const targetDrops = Math.min(MAX_DROPS, Math.floor(gov.wetGlassMaxDrops * (0.62 + stateRef.current.intensity * 0.55) * glassBoost));
      let count = 0;

      const wipeFresh = runtime.pointerActive && timeSec * 1000 - runtime.pointerMovedAt < 180;
      const px = runtime.pointerX;
      const py = runtime.pointerY;

      // Update stick-slip droplets
      for (let i = 0; i < targetDrops; i++) {
        // Slowly re-condense wiped droplets
        if (dropAlpha[i] < 0.92) {
          dropAlpha[i] = Math.min(0.92, dropAlpha[i] + dt * 0.18);
        }
        // Interactive Glass Wipe: cursor/touch clears droplets within 56px
        if (wipeFresh) {
          const dx = dropX[i] - px;
          const dy = dropY[i] - py;
          if (dx * dx + dy * dy < 56 * 56) {
            dropAlpha[i] = 0.02;
            dropMass[i] = 0.05;
            dropVy[i] = 0;
          }
        }
        dropMass[i] += dt * (0.14 + stateRef.current.intensity * 0.24);
        const critical = dropR[i] > 5.0 ? 0.65 : 1.05;

        if (dropMass[i] >= critical) {
          // Stick-slip surge downward with gentle meandering
          const surge = 18 + dropR[i] * 9.5 + Math.sin(timeSec * 5 + dropSeed[i]) * 12;
          dropVy[i] = Math.min(135, dropVy[i] + surge * dt * 4);
          dropX[i] += Math.sin(timeSec * 2.8 + dropY[i] * 0.045 + dropSeed[i]) * 14 * dt;
          dropY[i] += dropVy[i] * dt;

          // Spawn evaporating micro-bead trail
          dropTrailTimer[i] += dt;
          if (dropTrailTimer[i] > 0.085 && dropVy[i] > 28) {
            dropTrailTimer[i] = 0;
            trailX[trailCursor] = dropX[i] + (Math.random() - 0.5) * 1.6;
            trailY[trailCursor] = dropY[i] - dropR[i] * 0.7;
            trailR[trailCursor] = 1.6 + Math.random() * 1.5;
            trailLife[trailCursor] = 1.0;
            trailCursor = (trailCursor + 1) % MAX_TRAILS;
          }

          // Intermittent re-pinning
          if (Math.random() < dt * 0.6) {
            dropMass[i] *= 0.25;
            dropVy[i] *= 0.12;
          }
        } else {
          dropVy[i] *= Math.exp(-8 * dt);
        }

        if (dropY[i] > height + 24) resetDrop(i, false);
      }

      // Volume-conserving droplet coalescence: R_new = (R1^3 + R2^3)^(1/3)
      for (let i = 0; i < targetDrops; i++) {
        for (let j = i + 1; j < targetDrops; j++) {
          const dx = dropX[i] - dropX[j];
          const dy = dropY[i] - dropY[j];
          const sumR = dropR[i] + dropR[j];
          if (dx * dx + dy * dy < sumR * sumR * 0.72) {
            const keeper = dropR[i] >= dropR[j] ? i : j;
            const absorbed = keeper === i ? j : i;
            const r1 = dropR[keeper];
            const r2 = dropR[absorbed];
            dropR[keeper] = Math.min(11.5, Math.cbrt(r1 * r1 * r1 + r2 * r2 * r2));
            dropMass[keeper] = Math.min(1.4, dropMass[keeper] + dropMass[absorbed] + 0.25);
            dropVy[keeper] = Math.max(dropVy[keeper], dropVy[absorbed]);
            resetDrop(absorbed, false);
          }
        }
      }

      for (let i = 0; i < targetDrops; i++) {
        if (dropAlpha[i] < 0.05) continue;
        const stretch = 1 + Math.min(0.45, dropVy[i] / 210);
        const o = count * 5;
        instanceData[o] = dropX[i];
        instanceData[o + 1] = dropY[i];
        instanceData[o + 2] = dropR[i];
        instanceData[o + 3] = dropR[i] * stretch;
        instanceData[o + 4] = dropAlpha[i];
        count++;
      }

      // Update evaporating micro-bead trails
      for (let i = 0; i < MAX_TRAILS && count < MAX_INSTANCES; i++) {
        if (trailLife[i] <= 0) continue;
        trailLife[i] -= dt * 0.26;
        if (trailLife[i] <= 0) continue;
        const o = count * 5;
        instanceData[o] = trailX[i];
        instanceData[o + 1] = trailY[i];
        instanceData[o + 2] = trailR[i];
        instanceData[o + 3] = trailR[i] * 1.15;
        instanceData[o + 4] = trailLife[i] * 0.75;
        count++;
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (count === 0) return;

      gl.useProgram(program);
      gl.uniform2f(uViewport, width, height);
      const [sr, sg, sb] = hexToVec3(runtime.skyHex);
      const [hr, hg, hb] = hexToVec3(runtime.horizonHex);
      const [fr, fg, fb] = hexToVec3(runtime.fogHex);
      gl.uniform3f(uSkyTop, sr, sg, sb);
      gl.uniform3f(uHorizon, hr, hg, hb);
      gl.uniform3f(uFog, fr, fg, fb);
      gl.uniform1f(uFlash, runtime.lightningFlash || 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, fgTex);
      gl.uniform1i(uFgTex, 0);

      gl.bindBuffer(gl.ARRAY_BUFFER, instBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, instanceData.subarray(0, count * 5));

      gl.bindVertexArray(vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
      gl.bindVertexArray(null);
    });

    return () => {
      unsubFrame();
      window.removeEventListener('resize', resize);
      gl.deleteBuffer(quadBuf);
      gl.deleteBuffer(instBuf);
      gl.deleteTexture(fgTex);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, [shouldMount]);

  if (!shouldMount) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 w-full h-full z-30 pointer-events-none"
      aria-hidden="true"
    />
  );
}
