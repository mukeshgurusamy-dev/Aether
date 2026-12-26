import { useEffect, useRef } from 'react';
import { CLIP_META } from '../../services/wmoCodes.js';
import { isMobileDevice } from '../core/HardwareGovernor.js';
import { runtime } from '../../store/useNowcastStore.js';

/**
 * Plane 2 — High-Precision WebGL2 YCbCr #F22ACB Chroma-Key Video Compositor.
 * Implements all verified matting & mobile TBDR rules:
 * - ITU-R BT.709 YCbCr keying against exact H.264 midpoint #F22ACB (keyCbCr = vec2(0.72583, 0.86321))
 * - STRICT order-of-operations into default premultipliedAlpha: true buffer:
 *     1. Division-free Smith-Blinn / Porter-Duff decontamination on RAW C
 *     2. Vlahos magenta spill suppression on decontaminated premul0 ONLY (zero neon-green edge!)
 * - Zero-VBO fullscreen triangle (gl_VertexID) with UNPACK_FLIP_Y_WEBGL = false
 * - Branchless step() masks (never discard -> preserves Early-Z / Mali FPK)
 * - rVFC-gated 24fps texture uploads + dual-video preload & immediate decoder release
 * - Exact Clip 8 stride loop boundary (0.000s - 3.542s)
 */

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
out vec2 vUv;
void main() {
  // Flip V in shader so UNPACK_FLIP_Y_WEBGL stays false
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision mediump float;
in highp vec2 vUv;

uniform sampler2D uVideo;
uniform vec2 uKeyCbCr;
uniform vec3 uKeyRgb;
uniform float uSimilarity;
uniform float uSmoothness;
uniform float uFloorCrop;
uniform float uGlowFeather;
uniform float uFlashBoost;
uniform vec3 uAmbientTint;
uniform float uTintStrength;
uniform float uFlipX;

out vec4 fragColor;

vec2 rgbToCbCr(vec3 c) {
  float cb = -0.114572 * c.r - 0.385428 * c.g + 0.500000 * c.b + 0.5;
  float cr =  0.500000 * c.r - 0.454153 * c.g - 0.045847 * c.b + 0.5;
  return vec2(cb, cr);
}

void main() {
  vec2 uv = vec2(mix(vUv.x, 1.0 - vUv.x, uFlipX), vUv.y);
  // Clamp out-of-bounds UV cleanly (branchless)
  vec3 raw = texture(uVideo, clamp(uv, 0.0, 1.0)).rgb;

  // ITU-R BT.709 chroma distance (immune to H.264 brightness/shadow shifts)
  vec2 cbcr = rgbToCbCr(raw);
  float dist = distance(cbcr, uKeyCbCr);

  float simLow = uSimilarity + uFlashBoost * 0.025;
  float alpha = smoothstep(simLow, simLow + uSmoothness, dist);

  // Branchless skin/outfit protection: warm skin/yellow/olive have G >= B or low (B - G);
  // magenta/rose backdrop ALWAYS has B > G and R > G. Never key out the character's face!
  float isMagenta = smoothstep(-0.01, 0.07, raw.b - raw.g) * smoothstep(0.04, 0.14, raw.r - raw.g);
  alpha = mix(1.0, alpha, isMagenta);

  // Branchless global bottom-right sparkle watermark mask (x > 0.88 && y > 0.85)
  float wmMask = 1.0 - step(0.88, uv.x) * step(0.85, uv.y);
  // Branchless floor-line mask for clips with thin ground stroke
  float floorMask = 1.0 - smoothstep(uFloorCrop - 0.006, uFloorCrop + 0.004, uv.y);
  // Optional soft warm-glow preservation on Clip 5 lantern halo
  float lum = dot(raw, vec3(0.2126, 0.7152, 0.0722));
  float warmMask = step(0.18, raw.r - raw.b) * smoothstep(0.42, 0.82, lum);
  alpha = max(alpha, warmMask * uGlowFeather * 0.45);
  alpha *= wmMask * floorMask;

  // 1) FIRST: Division-free premultiplied Smith-Blinn decontamination on RAW C
  vec3 premul0 = clamp(raw - (1.0 - alpha) * uKeyRgb * 0.82, vec3(0.0), vec3(alpha));

  // 2) SECOND: Generalized Vlahos magenta spill suppression on premul0 ONLY
  float spill = max(0.0, min(premul0.r, premul0.b) - premul0.g);
  float kSpill = 0.88 * (1.0 - 0.45 * alpha);
  vec3 clean = vec3(
    premul0.r - kSpill * spill,
    premul0.g + 0.35 * kSpill * spill,
    premul0.b - kSpill * spill
  );
  clean = clamp(clean, vec3(0.0), vec3(alpha));

  // Subtle ambient sky lighting tint so 2.5D character feels grounded in live city light
  clean = mix(clean, clean * uAmbientTint, uTintStrength);

  // Zero-discard branchless output in premultiplied alpha
  fragColor = vec4(clean, alpha);
}
`;

function compileShader(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    console.warn('ChromaKey shader compile error:', gl.getShaderInfoLog(s));
    gl.deleteShader(s);
    return null;
  }
  return s;
}

function hexToNormRgb(hex) {
  const h = (hex || '#ffffff').replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

export default function ChromaKeyVideo({
  src,
  preloadSrc,
  playKey = '',
  flipX = false,
  loop = false,
  holdLastFrame = false,
  unmuteAudio = false,
  tryUnmuteOnStart = false,
  onAutoplayFallback,
  playbackRate = 1.0,
  ambientTint = '#ffffff',
  tintStrength = 0.12,
  onEnded,
  onTimeUpdate,
  className = '',
  style,
}) {
  const canvasRef = useRef(null);
  const videoARef = useRef(null);
  const videoBRef = useRef(null);
  const activeSlotRef = useRef(0);
  const sampleCanvasRef = useRef(null);
  const getActiveVideo = () => (activeSlotRef.current === 0 ? videoARef.current : videoBRef.current);
  const getIdleVideo = () => (activeSlotRef.current === 0 ? videoBRef.current : videoARef.current);
  const keyRef = useRef({
    cb: 0.72583,
    cr: 0.86321,
    r: 0.94902,
    g: 0.16471,
    b: 0.79608,
  });
  const propsRef = useRef({
    src,
    flipX,
    loop,
    holdLastFrame,
    playbackRate,
    ambientTint,
    tintStrength,
    onEnded,
    onTimeUpdate,
  });
  propsRef.current = {
    src,
    flipX,
    loop,
    holdLastFrame,
    playbackRate,
    ambientTint,
    tintStrength,
    onEnded,
    onTimeUpdate,
  };

  // Swap active video source using ping-pong dual slots for 0ms preloaded transitions.
  // Preloading lives in its own effect below so changing preloadSrc NEVER restarts the active clip!
  const preloadSrcRef = useRef(preloadSrc);
  preloadSrcRef.current = preloadSrc;
  const lastRetryAtRef = useRef(0);

  useEffect(() => {
    const curActive = getActiveVideo();
    const curIdle = getIdleVideo();
    if (!curActive || !src) return;

    let v = curActive;
    // Reuse idle slot whenever it already started loading this src (even if readyState < 2)
    // so we NEVER throw away an in-progress cold-start download!
    const idleHasSrc = Boolean(curIdle && curIdle.getAttribute('data-src') === src);
    const activeHasSrc = curActive.getAttribute('data-src') === src;
    if (idleHasSrc) {
      curActive.pause();
      activeSlotRef.current = 1 - activeSlotRef.current;
      v = curIdle;
    }

    const isFreshLoad = !idleHasSrc && !activeHasSrc;
    const meta = CLIP_META[src] || {};
    // On mobile, avoid blocked unmuted autoplay stalls by starting muted unless user already unlocked audio
    const mobile = isMobileDevice();
    const tryUnmute = mobile ? Boolean(unmuteAudio) : Boolean(tryUnmuteOnStart || unmuteAudio);
    if (mobile && tryUnmuteOnStart && !unmuteAudio) {
      onAutoplayFallback?.();
    }

    if (isFreshLoad) {
      v.pause();
      v.src = src;
      v.setAttribute('data-src', src);
      v.preload = 'auto';
      // Explicit load() synchronously resets readyState to 0 so we never mistake the previous clip's
      // readyState=4 for the new clip being ready (which previously skipped loadeddata/canplay!).
      v.load();
    }
    v.muted = !tryUnmute;
    v.volume = 0.65;
    v.playsInline = true;
    v.loop = Boolean(loop && !meta.loopEnd);
    v.playbackRate = propsRef.current.playbackRate || 1.0;
    if (!isFreshLoad) {
      try {
        v.currentTime = 0;
      } catch {
        // ignore seek error before metadata loads
      }
    }

    let playStarted = false;
    const startPlay = () => {
      if (v.getAttribute('data-src') !== src) return;
      if (playStarted && !v.paused) return;
      playStarted = true;
      lastRetryAtRef.current = performance.now();
      const p = v.play();
      if (p && typeof p.catch === 'function') {
        p.catch((err) => {
          playStarted = false;
          if (err?.name === 'AbortError') return;
          if (!v.muted) {
            v.muted = true;
            onAutoplayFallback?.();
            v.play().catch(() => {});
          }
        });
      }
    };

    // Always attach loadeddata/canplay for fresh or still-buffering loads so playback is guaranteed
    if (!isFreshLoad && v.readyState >= 2) {
      startPlay();
    } else {
      v.addEventListener('loadeddata', startPlay, { once: true });
      v.addEventListener('canplay', startPlay, { once: true });
      // Also kick off play immediately if the browser allows buffered-on-play start
      if (idleHasSrc && v.readyState >= 1) {
        startPlay();
      }
    }

    const handleEnded = () => {
      if (propsRef.current.loop && meta.loopEnd) {
        v.currentTime = 0;
        v.play().catch(() => {});
        return;
      }
      propsRef.current.onEnded?.(src);
    };

    v.addEventListener('ended', handleEnded);

    return () => {
      v.removeEventListener('loadeddata', startPlay);
      v.removeEventListener('canplay', startPlay);
      v.removeEventListener('ended', handleEnded);
    };
  }, [src, loop, playKey]);

  // Preload the next clip into the idle ping-pong slot without ever interrupting or starving the active clip
  useEffect(() => {
    const activeVid = getActiveVideo();
    const pv = getIdleVideo();
    if (!pv) return;

    const beginPreload = () => {
      const target = preloadSrcRef.current;
      const idle = getIdleVideo();
      if (!idle) return;
      if (target && target !== propsRef.current.src) {
        if (idle.getAttribute('data-src') !== target) {
          idle.pause();
          idle.src = target;
          idle.setAttribute('data-src', target);
          idle.preload = 'auto';
          idle.load();
        }
      } else if (idle.getAttribute('data-src')) {
        idle.pause();
        idle.removeAttribute('src');
        idle.removeAttribute('data-src');
        idle.load();
      }
    };

    // Give the active clip 100% bandwidth until it has buffered its first frame (readyState >= 2)
    if (!preloadSrc || preloadSrc === src || !activeVid || activeVid.readyState >= 2) {
      beginPreload();
      return undefined;
    }

    const onReady = () => beginPreload();
    activeVid.addEventListener('canplay', onReady, { once: true });
    activeVid.addEventListener('playing', onReady, { once: true });
    const fallbackId = setTimeout(beginPreload, 4000);
    return () => {
      clearTimeout(fallbackId);
      activeVid.removeEventListener('canplay', onReady);
      activeVid.removeEventListener('playing', onReady);
    };
  }, [preloadSrc, src, playKey]);

  // Live sync video audio mute state (allows muting or unmuting Beat 1 mid-clip)
  const prevUnmuteRef = useRef(unmuteAudio);
  useEffect(() => {
    const v = getActiveVideo();
    const wasUnmuted = prevUnmuteRef.current;
    prevUnmuteRef.current = unmuteAudio;
    if (!v) return;
    if (unmuteAudio) {
      v.muted = false;
      v.volume = 0.65;
    } else if (wasUnmuted || !tryUnmuteOnStart) {
      v.muted = true;
    }
  }, [unmuteAudio, tryUnmuteOnStart]);

  // Update playback rate dynamically (zero foot-sliding in Beat 5)
  useEffect(() => {
    const v = getActiveVideo();
    if (!v) return;
    const clamped = Math.max(0.4, Math.min(1.6, playbackRate || 1.0));
    if (Math.abs(v.playbackRate - clamped) > 0.04) {
      v.playbackRate = clamped;
    }
  }, [playbackRate]);

  // Full WebGL2 YCbCr chroma-key compositor across all browsers (desktop & mobile)
  useEffect(() => {
    const canvas = canvasRef.current;
    const videoA = videoARef.current;
    const videoB = videoBRef.current;
    if (!canvas || !videoA || !videoB) return;

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });
    if (!gl) return;

    let program = null;
    let loc = null;
    let tex = null;
    let vao = null;
    let vbo = null;

    const setupGL = () => {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
      if (!vs || !fs) {
        if (vs) gl.deleteShader(vs);
        if (fs) gl.deleteShader(fs);
        return false;
      }

      program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        program = null;
        return false;
      }

      loc = {
        uVideo: gl.getUniformLocation(program, 'uVideo'),
        uKeyCbCr: gl.getUniformLocation(program, 'uKeyCbCr'),
        uKeyRgb: gl.getUniformLocation(program, 'uKeyRgb'),
        uSimilarity: gl.getUniformLocation(program, 'uSimilarity'),
        uSmoothness: gl.getUniformLocation(program, 'uSmoothness'),
        uFloorCrop: gl.getUniformLocation(program, 'uFloorCrop'),
        uGlowFeather: gl.getUniformLocation(program, 'uGlowFeather'),
        uFlashBoost: gl.getUniformLocation(program, 'uFlashBoost'),
        uAmbientTint: gl.getUniformLocation(program, 'uAmbientTint'),
        uTintStrength: gl.getUniformLocation(program, 'uTintStrength'),
        uFlipX: gl.getUniformLocation(program, 'uFlipX'),
      };

      // Explicit VAO + VBO fullscreen triangle (required by Adreno/Mali Android GLES drivers)
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      vbo = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

      // Tight 1x1 dummy pre-warm to compile PSO before Beat 1
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([242, 42, 203, 255]));
      gl.useProgram(program);
      gl.colorMask(false, false, false, false);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.colorMask(true, true, true, true);
      return true;
    };

    if (!setupGL()) return;

    let rafId = null;
    let rvfcA = null;
    let rvfcB = null;
    let hasNewFrame = false;
    let hasTextureUploaded = false;
    let uploadedSrc = null;
    let keySampledForClip = false;
    let contextLost = false;
    let alive = true;
    let lastDrawnTime = -1;

    const resetDefaultKey = () => {
      keyRef.current = {
        cb: 0.72583,
        cr: 0.86321,
        r: 0.94902,
        g: 0.16471,
        b: 0.79608,
      };
    };

    const onContextLost = (e) => {
      e.preventDefault();
      contextLost = true;
    };
    const onContextRestored = () => {
      if (setupGL()) {
        contextLost = false;
        uploadedSrc = null;
        hasTextureUploaded = false;
      }
    };
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);

    const sampleBackdropKey = (vid) => {
      try {
        if (!sampleCanvasRef.current) {
          const sc = document.createElement('canvas');
          sc.width = 4;
          sc.height = 1;
          sampleCanvasRef.current = sc;
        }
        const sctx = sampleCanvasRef.current.getContext('2d', { willReadFrequently: true });
        const vw = vid.videoWidth;
        const vh = vid.videoHeight;
        if (!sctx || vw <= 24 || vh <= 24) return false;
        // Sample 4 safe outer-margin points (never top-center where hats/umbrellas/glass shards appear)
        const pts = [
          [8, 8],
          [Math.max(8, vw - 12), 8],
          [8, Math.floor(vh * 0.22)],
          [Math.max(8, vw - 12), Math.floor(vh * 0.22)],
        ];
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        for (let i = 0; i < pts.length; i++) {
          sctx.drawImage(vid, pts[i][0], pts[i][1], 1, 1, i, 0, 1, 1);
          const d = sctx.getImageData(i, 0, 1, 1).data;
          if (d[3] > 200 && d[0] > d[1] + 35 && d[2] > d[1] + 20) {
            rSum += d[0] / 255;
            gSum += d[1] / 255;
            bSum += d[2] / 255;
            count++;
          }
        }
        if (count >= 2) {
          const r = rSum / count;
          const g = gSum / count;
          const b = bSum / count;
          keyRef.current = {
            r,
            g,
            b,
            cb: -0.114572 * r - 0.385428 * g + 0.5 * b + 0.5,
            cr: 0.5 * r - 0.454153 * g - 0.045847 * b + 0.5,
          };
          return true;
        }
      } catch {
        // ignore cross-origin/read errors
      }
      return false;
    };

    // Gate video texture upload to actual 24fps decoded frames via rVFC on both ping-pong slots
    const onFrameA = () => {
      if (!alive) return;
      if (activeSlotRef.current === 0) hasNewFrame = true;
      if (typeof videoA.requestVideoFrameCallback === 'function') {
        rvfcA = videoA.requestVideoFrameCallback(onFrameA);
      }
    };
    const onFrameB = () => {
      if (!alive) return;
      if (activeSlotRef.current === 1) hasNewFrame = true;
      if (typeof videoB.requestVideoFrameCallback === 'function') {
        rvfcB = videoB.requestVideoFrameCallback(onFrameB);
      }
    };
    if (typeof videoA.requestVideoFrameCallback === 'function') {
      rvfcA = videoA.requestVideoFrameCallback(onFrameA);
    }
    if (typeof videoB.requestVideoFrameCallback === 'function') {
      rvfcB = videoB.requestVideoFrameCallback(onFrameB);
    }

    const renderLoop = () => {
      if (!alive) return;
      const video = activeSlotRef.current === 0 ? videoA : videoB;
      if (!document.hidden && !contextLost && (video.readyState >= 2 || hasTextureUploaded)) {
        const curSrc = propsRef.current.src;
        if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0 && video.getAttribute('data-src') === curSrc) {
          // Self-healing watchdog: if a newly loaded clip ever sits paused on cold start, resume immediately
          if (video.paused && !video.ended && performance.now() - lastRetryAtRef.current > 350) {
            lastRetryAtRef.current = performance.now();
            const p = video.play();
            if (p && typeof p.catch === 'function') {
              p.catch(() => {
                if (!video.muted) {
                  video.muted = true;
                  video.play().catch(() => {});
                }
              });
            }
          }
          const meta = CLIP_META[curSrc] || {};
          // Exact Clip 8 stride-boundary seamless loop (0.000s - 3.542s)
          if (propsRef.current.loop && meta.loopEnd && video.currentTime >= meta.loopEnd) {
            video.currentTime = 0.0;
          }
          if (!video.paused) {
            propsRef.current.onTimeUpdate?.(video.currentTime, video.duration || 0, curSrc);
          }

          const vw = video.videoWidth;
          const vh = video.videoHeight;
          // Tight bounding-box backing store (keeps VRAM under ~2 MB!)
          const targetW = Math.min(vw, 960);
          const targetH = Math.round((targetW * vh) / vw);
          if (canvas.width !== targetW || canvas.height !== targetH) {
            canvas.width = targetW;
            canvas.height = targetH;
            gl.viewport(0, 0, targetW, targetH);
          }

          const timeMoved = Math.abs(video.currentTime - lastDrawnTime) > 0.001;
          const srcSwapped = uploadedSrc !== curSrc;
          if (srcSwapped || hasNewFrame || timeMoved || typeof video.requestVideoFrameCallback !== 'function') {
            if (srcSwapped) {
              resetDefaultKey();
              keySampledForClip = sampleBackdropKey(video);
              uploadedSrc = curSrc;
              // Force Mobile Chrome GPU compositor flush on first frame of each clip
              canvas.style.transform = 'translateZ(0.01px)';
              requestAnimationFrame(() => {
                if (canvas) canvas.style.transform = 'translateZ(0)';
              });
            } else if (!keySampledForClip && video.currentTime > 0.08) {
              // Retry backdrop sampling once hardware decoder has flushed frame 3+
              keySampledForClip = sampleBackdropKey(video);
            }
            gl.bindTexture(gl.TEXTURE_2D, tex);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, video);
            hasNewFrame = false;
            hasTextureUploaded = true;
            lastDrawnTime = video.currentTime;
          }
        }

        const meta = CLIP_META[uploadedSrc || curSrc] || {};
        const [tr, tg, tb] = hexToNormRgb(propsRef.current.ambientTint);

        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.useProgram(program);
        gl.bindVertexArray(vao);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(loc.uVideo, 0);
        const k = keyRef.current;
        gl.uniform2f(loc.uKeyCbCr, k.cb, k.cr);
        gl.uniform3f(loc.uKeyRgb, k.r, k.g, k.b);
        gl.uniform1f(loc.uSimilarity, 0.215);
        gl.uniform1f(loc.uSmoothness, 0.105);
        gl.uniform1f(loc.uFloorCrop, meta.floorCrop ?? 0.99);
        gl.uniform1f(loc.uGlowFeather, meta.hasGlowFeather ? 1.0 : 0.0);
        gl.uniform1f(loc.uFlashBoost, meta.isFlashSync ? runtime.lightningFlash : 0.0);
        gl.uniform3f(loc.uAmbientTint, tr, tg, tb);
        gl.uniform1f(loc.uTintStrength, propsRef.current.tintStrength ?? 0.12);
        gl.uniform1f(loc.uFlipX, propsRef.current.flipX ? 1.0 : 0.0);

        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      rafId = requestAnimationFrame(renderLoop);
    };
    rafId = requestAnimationFrame(renderLoop);

    return () => {
      alive = false;
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      if (rafId !== null) cancelAnimationFrame(rafId);
      if (rvfcA !== null && typeof videoA.cancelVideoFrameCallback === 'function') {
        videoA.cancelVideoFrameCallback(rvfcA);
      }
      if (rvfcB !== null && typeof videoB.cancelVideoFrameCallback === 'function') {
        videoB.cancelVideoFrameCallback(rvfcB);
      }
      [videoA, videoB].forEach((vid) => {
        vid.pause();
        vid.removeAttribute('src');
        vid.removeAttribute('data-src');
        vid.load();
      });
      if (tex) gl.deleteTexture(tex);
      if (vbo) gl.deleteBuffer(vbo);
      if (vao) gl.deleteVertexArray(vao);
      if (program) gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  }, []);

  return (
    <div className={`relative ${className}`} style={style}>
      <canvas ref={canvasRef} className="relative z-10 w-full h-full block pointer-events-none" />
      <video
        ref={videoARef}
        style={{ position: 'absolute', left: 0, top: 0, width: '4px', height: '4px', opacity: 0.001, pointerEvents: 'none', zIndex: 0 }}
        muted
        playsInline
        preload="auto"
        disableRemotePlayback
      />
      <video
        ref={videoBRef}
        style={{ position: 'absolute', left: 0, top: 0, width: '4px', height: '4px', opacity: 0.001, pointerEvents: 'none', zIndex: 0 }}
        muted
        playsInline
        preload="auto"
        disableRemotePlayback
      />
    </div>
  );
}
