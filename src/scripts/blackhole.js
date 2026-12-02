// Scroll-driven black hole for the home page.
//
// As the section scrolls in, the frame pops up, the view jumps to hyperspace
// (thousands of instanced light streaks), drops out with a flash, and arrives at
// a black hole. The black hole is ray traced per pixel in WebGL2: light rays bend
// around a Schwarzschild mass (Rs = 1), cross a thin accretion disk with Doppler
// beaming and gravitational redshift, and the background stars get lensed into
// the photon ring. Everything renders in HDR with a bloom pass and ACES tone map.

const section = document.getElementById("bh");
const canvas = document.getElementById("bh-canvas");
const frameEl = section?.querySelector(".bh-frame");
const hintEl = section?.querySelector(".bh-hint");
const yearEls = section ? [...section.querySelectorAll(".bh-year")] : [];
const showEls = section ? [...section.querySelectorAll("[data-show]")].map((el) => {
  const [a, b] = el.dataset.show.split(",").map(Number);
  return { el, a, b };
}) : [];

if (section && canvas) {
  try {
    init();
  } catch (err) {
    console.warn("black hole disabled:", err);
    section.classList.add("bh-off");
  }
}

function init() {
  const gl = canvas.getContext("webgl2", {
    antialias: false,
    alpha: false,
    depth: false,
    stencil: false,
    powerPreference: "high-performance",
  });
  if (!gl) throw new Error("no webgl2");

  let hdr = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");

  // ---------- shaders ----------
  const FULL_VS = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const BH_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform vec2 uRes;
uniform float uTime, uReveal, uDist, uYaw, uPitch;

float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }

// Blackbody colour for a temperature in kelvin, in linear light.
vec3 blackbody(float t){
  t = clamp(t, 1000.0, 40000.0) / 100.0;
  vec3 c;
  c.r = t <= 66.0 ? 1.0 : clamp(1.2929362 * pow(t - 60.0, -0.1332048), 0.0, 1.0);
  c.g = t <= 66.0 ? clamp(0.3900816 * log(t) - 0.6318414, 0.0, 1.0) : clamp(1.1298909 * pow(t - 60.0, -0.0755148), 0.0, 1.0);
  c.b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.5432068 * log(t - 10.0) - 1.1962541, 0.0, 1.0));
  return pow(c, vec3(2.2));
}

vec3 stars(vec3 d, float scale, float dens, float gain){
  vec3 id = floor(d * scale);
  vec3 h = hash33(id);
  if (h.x > dens) return vec3(0.0);
  vec3 sd = normalize(id + 0.25 + 0.5 * hash33(id + 19.7));
  vec3 q = sd * scale - id;
  if (any(lessThan(q, vec3(0.2))) || any(greaterThan(q, vec3(0.8)))) return vec3(0.0);
  vec3 dv = sd - d;
  float sig = 0.7 / (1.6 * uRes.y);
  float b = exp(-dot(dv, dv) / (2.0 * sig * sig));
  float mag = pow(h.y, 10.0) * 9.0 + 0.05;
  float tw = 0.82 + 0.18 * sin(uTime * (0.7 + 2.3 * h.z) + h.y * 50.0);
  return blackbody(mix(3000.0, 15000.0, h.z * h.z)) * b * mag * tw * gain;
}

vec3 sky(vec3 d){
  vec3 n = normalize(vec3(0.25, 1.0, -0.35));
  float b = dot(d, n);
  float band = exp(-b * b * 16.0);
  float f = fbm(d * 3.5 + 3.0);
  float dust = smoothstep(0.38, 0.72, fbm(d * 7.0 + 11.0));
  vec3 neb = mix(vec3(0.6, 0.47, 0.36), vec3(0.32, 0.42, 0.75), f);
  vec3 c = neb * band * (0.2 + 0.8 * f) * (1.0 - 0.8 * dust * band) * 0.09;
  c += vec3(0.0015, 0.002, 0.004);
  c += stars(d, 60.0, 0.12, 2.0);
  c += stars(d, 110.0, 0.14, 1.0);
  c += stars(d, 190.0, 0.16, 0.5) * (0.3 + 2.0 * band);
  return c;
}

void main(){
  if (uReveal <= 0.001) { o = vec4(0.0, 0.0, 0.0, 1.0); return; }
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

  vec3 ro = uDist * vec3(cos(uPitch) * sin(uYaw), sin(uPitch), cos(uPitch) * cos(uYaw));
  vec3 fw = normalize(-ro);
  vec3 rt = normalize(cross(fw, normalize(vec3(0.13, 1.0, 0.0))));
  vec3 up = cross(rt, fw);
  vec3 vel = normalize(fw * 1.6 + uv.x * rt + uv.y * up);
  vec3 pos = ro;

  vec3 hv = cross(pos, vel);
  float h2 = dot(hv, hv);

  vec3 col = vec3(0.0);
  float trans = 1.0;
  bool captured = false;

  for (int i = 0; i < 320; i++){
    float r = length(pos);
    float dt = max(0.03, 0.07 * r);
    vec3 prev = pos;
    vel += -1.5 * h2 * pos / pow(r, 5.0) * dt;
    pos += vel * dt;

    // thin accretion disk in the y = 0 plane
    if (prev.y * pos.y < 0.0){
      vec3 p = mix(prev, pos, prev.y / (prev.y - pos.y));
      float rr = length(p.xz);
      if (rr > 2.4 && rr < 15.0){
        float ang = atan(p.z, p.x);
        float omega = sqrt(0.5 / (rr * rr * rr));
        float a2 = ang - uTime * omega * 1.6;
        float f = fbm(vec3(rr * 2.6, cos(a2) * 2.4, sin(a2) * 2.4));
        float g2 = fbm(vec3(rr * 9.0, cos(a2) * 5.0 + 4.0, sin(a2) * 5.0));
        float dens = (f * 0.8 + g2 * 0.45) * (0.82 + 0.18 * sin(rr * 5.0 + g2 * 6.0)) * 1.35;
        float fade = smoothstep(2.4, 3.4, rr) * (1.0 - smoothstep(6.5, 14.0, rr));

        vec3 vdir = normalize(vec3(-p.z, 0.0, p.x));
        float beta = min(sqrt(0.5 / rr), 0.75);
        float gam = inversesqrt(1.0 - beta * beta);
        float cosT = dot(vdir, -normalize(vel));
        float g = sqrt(max(1.0 - 1.0 / rr, 0.0)) / (gam * (1.0 - beta * cosT));

        float temp = 7200.0 * pow(3.0 / rr, 0.75) * g;
        vec3 em = blackbody(temp) * pow(g, 3.5) * pow(3.0 / rr, 1.5) * 2.6;
        float alpha = clamp(dens * fade, 0.0, 1.0) * 0.94;
        col += trans * em * alpha;
        trans *= 1.0 - alpha;
      }
    }

    float r2 = length(pos);
    if (r2 < 1.0){ captured = true; break; }
    if (r2 > uDist + 4.0 && dot(pos, vel) > 0.0) break;
    if (trans < 0.01) break;
  }

  if (!captured) col += trans * sky(normalize(vel));
  o = vec4(col * uReveal, 1.0);
}`;

  const STREAK_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 aStar;
uniform float uTravel, uSpeed, uAspect, uDepth, uPx;
out float vFade, vSide, vAlong;
out vec3 vCol;
void main(){
  float z = mod(aStar.z - uTravel, uDepth) + 0.06;
  float len = 0.015 + uSpeed * 0.045;
  vec2 head = aStar.xy / z;
  vec2 tail = aStar.xy / (z + len);
  vec2 dir = head - tail;
  float l = length(dir);
  dir = l > 1e-6 ? dir / l : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float w = uPx * (0.9 + 1.8 / z);
  vec2 P = mix(tail - dir * w, head + dir * w, aCorner.x) + nrm * aCorner.y * w;
  gl_Position = vec4(P.x / uAspect, P.y, 0.0, 1.0);
  vFade = smoothstep(uDepth, uDepth * 0.55, z) * smoothstep(0.0, 0.3, z);
  float s = fract(aStar.w * 7.31);
  vCol = s > 0.86 ? vec3(1.0, 0.78, 0.58) : (s > 0.6 ? vec3(0.95, 0.97, 1.0) : vec3(0.62, 0.76, 1.0));
  vSide = aCorner.y;
  vAlong = aCorner.x;
}`;

  const STREAK_FS = `#version 300 es
precision highp float;
in float vFade, vSide, vAlong;
in vec3 vCol;
out vec4 o;
uniform float uGain;
void main(){
  float core = pow(1.0 - abs(vSide), 2.2);
  float along = mix(0.15, 1.0, vAlong * vAlong);
  o = vec4(vCol * core * along * vFade * uGain, 1.0);
}`;

  const BRIGHT_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main(){
  vec3 c = texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb + texture(uTex, vUv + uTexel * vec2(1.0, -1.0)).rgb
         + texture(uTex, vUv + uTexel * vec2(-1.0, 1.0)).rgb + texture(uTex, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  c *= 0.25;
  float l = max(c.r, max(c.g, c.b));
  c *= smoothstep(0.45, 1.4, l);
  o = vec4(min(c, vec3(40.0)), 1.0);
}`;

  const BLUR_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uTex;
uniform vec2 uDir;
void main(){
  vec3 c = texture(uTex, vUv).rgb * 0.227027;
  c += (texture(uTex, vUv + uDir * 1.3846).rgb + texture(uTex, vUv - uDir * 1.3846).rgb) * 0.316216;
  c += (texture(uTex, vUv + uDir * 3.2308).rgb + texture(uTex, vUv - uDir * 3.2308).rgb) * 0.070270;
  o = vec4(c, 1.0);
}`;

  const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uScene, uBloom;
uniform float uFlash, uTime;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = texture(uScene, vUv).rgb + texture(uBloom, vUv).rgb * 0.9;
  c += uFlash * vec3(0.82, 0.9, 1.0);
  c = aces(c * 1.05);
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.85;
  c = pow(c, vec3(1.0 / 2.2));
  float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 97.0, vec2(12.9898, 78.233))) * 43758.5453);
  c += (n - 0.5) * (2.5 / 255.0);
  o = vec4(c, 1.0);
}`;

  function compile(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function program(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i);
      u[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { p, u };
  }

  const bhProg = program(FULL_VS, BH_FS);
  const streakProg = program(STREAK_VS, STREAK_FS);
  const brightProg = program(FULL_VS, BRIGHT_FS);
  const blurProg = program(FULL_VS, BLUR_FS);
  const compProg = program(FULL_VS, COMPOSITE_FS);

  // ---------- streak particles ----------
  const COUNT = 5000;
  const DEPTH = 20;
  const starData = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) {
    const r = 0.12 + 2.9 * Math.sqrt(Math.random());
    const a = Math.random() * Math.PI * 2;
    starData[i * 4] = Math.cos(a) * r;
    starData[i * 4 + 1] = Math.sin(a) * r;
    starData[i * 4 + 2] = Math.random() * DEPTH;
    starData[i * 4 + 3] = Math.random();
  }
  const streakVao = gl.createVertexArray();
  gl.bindVertexArray(streakVao);
  const cornerBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 0, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const starBuf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, starBuf);
  gl.bufferData(gl.ARRAY_BUFFER, starData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(1, 1);
  const emptyVao = gl.createVertexArray();
  gl.bindVertexArray(null);

  // ---------- render targets ----------
  function makeTarget(w, h) {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, hdr ? gl.RGBA16F : gl.RGBA8, w, h, 0, gl.RGBA, hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      gl.deleteTexture(t);
      gl.deleteFramebuffer(f);
      if (hdr) {
        hdr = false;
        return makeTarget(w, h);
      }
      throw new Error("framebuffer incomplete");
    }
    return { t, f, w, h };
  }
  const freeTarget = (x) => {
    if (!x) return;
    gl.deleteTexture(x.t);
    gl.deleteFramebuffer(x.f);
  };

  let scale = 0;
  let scene, bloomA, bloomB;
  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.max(2, Math.round(canvas.clientWidth * dpr));
    const ch = Math.max(2, Math.round(canvas.clientHeight * dpr));
    canvas.width = cw;
    canvas.height = ch;
    if (!scale) scale = Math.min(1, Math.sqrt(1100000 / (cw * ch)));
    const w = Math.max(2, Math.round(cw * scale));
    const h = Math.max(2, Math.round(ch * scale));
    freeTarget(scene);
    freeTarget(bloomA);
    freeTarget(bloomB);
    scene = makeTarget(w, h);
    bloomA = makeTarget(Math.max(2, w >> 2), Math.max(2, h >> 2));
    bloomB = makeTarget(bloomA.w, bloomA.h);
  }
  resize();
  new ResizeObserver(() => resize()).observe(canvas);

  // ---------- frame ----------
  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  let running = false;
  let last = 0;
  let time = 0;
  let travel = 0;
  let speed = 0.6;
  let prog = 0;
  let frameAvg = 16;

  // drag to orbit, with a little inertia
  let orbitYaw = 0, orbitPitch = 0, goalYaw = 0, goalPitch = 0;
  let hoverX = 0, hoverY = 0;
  let dragging = false, dragX = 0, dragY = 0;
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    dragX = e.clientX;
    dragY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    const r = canvas.getBoundingClientRect();
    hoverX = (e.clientX - r.left) / r.width - 0.5;
    hoverY = (e.clientY - r.top) / r.height - 0.5;
    if (!dragging) return;
    goalYaw -= (e.clientX - dragX) * 0.006;
    goalPitch = Math.min(1.1, Math.max(-1.1, goalPitch + (e.clientY - dragY) * 0.005));
    dragX = e.clientX;
    dragY = e.clientY;
  });
  const endDrag = () => { dragging = false; };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);
  canvas.addEventListener("pointerleave", () => { hoverX = 0; hoverY = 0; });
  let lastTune = 0;

  function readScroll() {
    const rect = section.getBoundingClientRect();
    const vh = window.innerHeight;
    const enter = Math.min(1, Math.max(0, 1 - rect.top / vh));
    const target = Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height - vh)));
    const e = 1 - Math.pow(1 - enter, 3);
    if (frameEl) {
      frameEl.style.transform = `scale(${0.8 + 0.2 * e})`;
      frameEl.style.borderRadius = `${28 * (1 - e)}px`;
      frameEl.style.opacity = String(0.25 + 0.75 * e);
    }
    return target;
  }

  function pass(prog, target) {
    gl.useProgram(prog.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.f : null);
    gl.viewport(0, 0, target ? target.w : canvas.width, target ? target.h : canvas.height);
  }
  function drawFull() {
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function bindTex(unit, tex) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  function frame(now) {
    if (!running) return;
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    time += dt * (reduceMotion ? 0.25 : 1);

    frameAvg += ((dt * 1000) - frameAvg) * 0.05;
    if (now - lastTune > 1500 && dt > 0) {
      lastTune = now;
      if (frameAvg > 26 && scale > 0.5) {
        scale = Math.max(0.5, scale * 0.9);
        resize();
      } else if (frameAvg < 13 && scale < 1) {
        scale = Math.min(1, scale * 1.1);
        resize();
      }
    }

    const target = readScroll();
    prog += (target - prog) * Math.min(1, dt * 6);
    const p = prog;

    // timeline: pop up, warp with the years, flash, arrive, orbit, fall in
    const warp = smooth(0.02, 0.08, p) * (1 - smooth(0.26, 0.32, p));
    const targetSpeed = 0.6 + warp * 40;
    speed += (targetSpeed - speed) * Math.min(1, dt * 3);
    travel += speed * dt * (reduceMotion ? 0.3 : 1);

    const reveal = smooth(0.29, 0.38, p);
    const streakGain = (1 - smooth(0.31, 0.42, p)) * (1.1 + speed * 0.025);
    const flash = Math.exp(-(((p - 0.305) / 0.016) ** 2)) * 1.3;
    const approach = smooth(0.33, 0.75, p);
    const fall = smooth(0.78, 0.95, p);
    const fallEase = fall * fall * (0.4 + 0.6 * fall);

    // the orbit drifts back to the scripted view as you fall
    const k = Math.min(1, dt * 5);
    orbitYaw += (goalYaw - orbitYaw) * k;
    orbitPitch += (goalPitch - orbitPitch) * k;
    const userAmt = 1 - fall;
    const dist = (34 - 23 * approach) * (1 - fallEase) + 1.45 * fallEase;
    const basePitch = 0.3 - 0.22 * approach;
    const pitch = Math.min(1.35, Math.max(-1.35, basePitch + (orbitPitch + hoverY * 0.06) * userAmt)) * (1 - fall) + 0.1 * fall;
    const yaw = 0.35 + approach * 0.9 + time * 0.012 + (orbitYaw + hoverX * 0.1) * userAmt;

    if (hintEl) hintEl.style.opacity = String(1 - smooth(0.01, 0.04, p));

    // years fly past during the warp, one at a time
    const y0 = 0.04, y1 = 0.27;
    const slot = (y1 - y0) / Math.max(1, yearEls.length);
    yearEls.forEach((el, i) => {
      const t = (p - (y0 + i * slot)) / slot;
      if (t <= 0 || t >= 1) {
        el.style.opacity = "0";
        return;
      }
      const vis = smooth(0, 0.25, t) * (1 - smooth(0.7, 1, t));
      el.style.opacity = vis.toFixed(3);
      el.style.transform = `translate(-50%, -50%) scale(${(0.7 + 0.6 * t).toFixed(4)})`;
      el.style.filter = `blur(${((1 - vis) * 6).toFixed(2)}px)`;
    });

    for (const { el, a, b } of showEls) {
      const vis = smooth(a, a + 0.04, p) * (1 - smooth(b - 0.03, b, p));
      el.style.opacity = vis.toFixed(3);
      el.style.pointerEvents = vis > 0.6 && el.classList.contains("bh-end") ? "auto" : "none";
    }

    // 1. black hole into the HDR scene
    pass(bhProg, scene);
    gl.disable(gl.BLEND);
    gl.uniform2f(bhProg.u.uRes, scene.w, scene.h);
    gl.uniform1f(bhProg.u.uTime, time);
    gl.uniform1f(bhProg.u.uReveal, reveal);
    gl.uniform1f(bhProg.u.uDist, dist);
    gl.uniform1f(bhProg.u.uYaw, yaw);
    gl.uniform1f(bhProg.u.uPitch, pitch);
    drawFull();

    // 2. hyperspace streaks, each one adding its own light
    if (streakGain > 0.002) {
      gl.useProgram(streakProg.p);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.uniform1f(streakProg.u.uTravel, travel);
      gl.uniform1f(streakProg.u.uSpeed, speed);
      gl.uniform1f(streakProg.u.uAspect, scene.w / scene.h);
      gl.uniform1f(streakProg.u.uDepth, DEPTH);
      gl.uniform1f(streakProg.u.uPx, 1.4 / scene.h);
      gl.uniform1f(streakProg.u.uGain, streakGain);
      gl.bindVertexArray(streakVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, COUNT);
      gl.disable(gl.BLEND);
    }

    // 3. bloom
    pass(brightProg, bloomA);
    bindTex(0, scene.t);
    gl.uniform1i(brightProg.u.uTex, 0);
    gl.uniform2f(brightProg.u.uTexel, 1 / scene.w, 1 / scene.h);
    drawFull();
    for (const spread of [1, 2.2]) {
      pass(blurProg, bloomB);
      bindTex(0, bloomA.t);
      gl.uniform1i(blurProg.u.uTex, 0);
      gl.uniform2f(blurProg.u.uDir, spread / bloomA.w, 0);
      drawFull();
      pass(blurProg, bloomA);
      bindTex(0, bloomB.t);
      gl.uniform2f(blurProg.u.uDir, 0, spread / bloomA.h);
      drawFull();
    }

    // 4. tone map to screen
    pass(compProg, null);
    bindTex(0, scene.t);
    bindTex(1, bloomA.t);
    gl.uniform1i(compProg.u.uScene, 0);
    gl.uniform1i(compProg.u.uBloom, 1);
    gl.uniform1f(compProg.u.uFlash, flash);
    gl.uniform1f(compProg.u.uTime, time);
    drawFull();
  }

  function start() {
    if (running) return;
    running = true;
    last = 0;
    requestAnimationFrame(frame);
  }
  function stop() {
    running = false;
  }

  let inView = false;
  new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    inView && !document.hidden ? start() : stop();
  }).observe(section);
  document.addEventListener("visibilitychange", () => {
    inView && !document.hidden ? start() : stop();
  });
  canvas.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    stop();
    section.classList.add("bh-off");
  });
}
