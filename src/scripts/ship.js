// Scroll-driven gunship for the home page.
//
// An original, battle-worn gunship ray marched from signed distance fields in
// WebGL2: chunky engine nacelles, swept scalloped wings, a canopy and cannons.
// It is lit with a physically based model (GGX specular, soft shadows, ambient
// occlusion, a sun key light and planet bounce light), weathered with panel
// lines, grime and chipped paint, and parked near a planet. Scrolling orbits the
// camera around it; at the end the engines fire and it leaves for hyperspace.

const section = document.getElementById("ship");
const canvas = document.getElementById("ship-canvas");
const frameEl = section?.querySelector(".bh-frame");
const hintEl = section?.querySelector(".bh-hint");

if (section && canvas) {
  try {
    init();
  } catch (err) {
    console.warn("ship disabled:", err);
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

  const FULL_VS = `#version 300 es
out vec2 vUv;
void main(){
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

  const SHIP_FS = `#version 300 es
precision highp float;
out vec4 o;
uniform vec2 uRes;
uniform float uTime, uThrust;
uniform vec3 uCamPos, uCamTarget, uShipPos;
uniform mat3 uShipRot;

const vec3 SUN = normalize(vec3(0.7, 0.38, 0.6));
const float PI = 3.14159265;

float hash13(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
vec3 hash33(vec3 p){ p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
float noise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p){ float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++){ s += a * noise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }

vec3 blackbody(float t){
  t = clamp(t, 1000.0, 40000.0) / 100.0;
  vec3 c;
  c.r = t <= 66.0 ? 1.0 : clamp(1.2929362 * pow(t - 60.0, -0.1332048), 0.0, 1.0);
  c.g = t <= 66.0 ? clamp(0.3900816 * log(t) - 0.6318414, 0.0, 1.0) : clamp(1.1298909 * pow(t - 60.0, -0.0755148), 0.0, 1.0);
  c.b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp(0.5432068 * log(t - 10.0) - 1.1962541, 0.0, 1.0));
  return pow(c, vec3(2.2));
}

// ---------- shape ----------
float sdBox(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0); }
float sdRBox(vec3 p, vec3 b, float r){ return sdBox(p, b - r) - r; }
float sdCylZ(vec3 p, float r, float h){ vec2 d = abs(vec2(length(p.xy), p.z)) - vec2(r, h); return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)); }
float smin(float a, float b, float k){ float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0); return mix(b, a, h) - k * h * (1.0 - h); }

// x: distance, y: material (1 hull, 2 glass, 3 engine core, 4 dark metal)
vec2 map(vec3 q){
  // fuselage: a chamfered wedge
  float fus = sdRBox(q - vec3(0.0, 0.0, 0.1), vec3(0.42, 0.3, 1.7), 0.06);
  fus = max(fus, dot(q - vec3(0.0, 0.05, 1.15), normalize(vec3(0.0, 0.75, 0.66))));
  fus = max(fus, dot(q - vec3(0.0, -0.05, 1.3), normalize(vec3(0.0, -0.6, 0.8))));
  fus = max(fus, dot(vec3(abs(q.x), q.y, q.z) - vec3(0.15, 0.0, 1.4), normalize(vec3(0.85, 0.0, 0.53))));
  fus = smin(fus, sdRBox(q - vec3(0.0, 0.33, -0.4), vec3(0.16, 0.08, 1.0), 0.04), 0.08);

  // canopy
  vec3 cq = q - vec3(0.0, 0.3, 0.72);
  float can = sdRBox(cq, vec3(0.24, 0.1, 0.38), 0.09);
  can = max(can, dot(cq - vec3(0.0, 0.0, 0.15), normalize(vec3(0.0, 0.8, 0.6))));

  // engine nacelles with intake lips, ribs and hollow nozzles
  vec3 nq = vec3(abs(q.x) - 0.82, q.y + 0.04, q.z + 1.05);
  float nac = sdCylZ(nq, 0.3, 0.85);
  nac = min(nac, sdCylZ(nq - vec3(0.0, 0.0, 0.88), 0.25, 0.1));
  nac = min(nac, sdCylZ(nq - vec3(0.0, 0.0, -0.92), 0.27, 0.1));
  nac = max(nac, -sdCylZ(nq - vec3(0.0, 0.0, -1.0), 0.2, 0.14));
  float rib = sdCylZ(vec3(nq.xy, mod(nq.z + 0.8, 0.32) - 0.16), 0.318, 0.025);
  nac = min(nac, max(rib, abs(nq.z) - 0.72));
  float core = sdCylZ(nq - vec3(0.0, 0.0, -0.97), 0.18, 0.02);

  // pylons
  float pyl = sdRBox(vec3(abs(q.x) - 0.5, q.y + 0.02, q.z + 0.9), vec3(0.3, 0.08, 0.45), 0.03);

  // swept, drooping wings with a scalloped trailing edge
  vec3 wq = q - vec3(0.0, -0.06, -0.35);
  wq.x = abs(wq.x);
  wq.y += wq.x * 0.14;
  wq.z += wq.x * 0.6;
  float wing = sdBox(wq - vec3(1.45, 0.0, 0.0), vec3(1.15, 0.028, 0.5)) - 0.008;
  float cx = clamp(floor((wq.x - 1.0) / 0.55 + 0.5), 0.0, 2.0) * 0.55 + 1.0;
  wing = max(wing, -(length(vec2(wq.x - cx, wq.z + 0.62)) - 0.27));
  vec3 tq = wq - vec3(2.55, -0.16, -0.05);
  float tip = sdRBox(tq, vec3(0.04, 0.22, 0.42), 0.02);
  tip = max(tip, dot(tq, normalize(vec3(0.0, -0.5, 0.85))) - 0.12);
  wing = min(wing, tip);

  // dorsal fin
  vec3 fq = q - vec3(0.0, 0.55, -1.2);
  fq.z += fq.y * 0.9;
  float fin = sdRBox(fq, vec3(0.025, 0.25, 0.35), 0.015);

  // twin cannons under the nose
  vec3 gq = vec3(abs(q.x) - 0.24, q.y + 0.24, q.z - 1.45);
  float gun = min(sdCylZ(gq, 0.035, 0.45), sdCylZ(gq - vec3(0.0, 0.0, -0.25), 0.06, 0.18));

  // greebles along the spine
  vec3 gr = q - vec3(0.0, 0.43, -0.4);
  gr.z = mod(gr.z + 0.12, 0.24) - 0.12;
  float greb = max(sdBox(gr, vec3(0.1, 0.025, 0.06)), abs(q.z + 0.4) - 0.9);

  float hull = min(min(fus, pyl), min(min(wing, fin), greb));
  vec2 res = vec2(hull, 1.0);
  if (nac < res.x) res = vec2(nac, 4.0);
  if (gun < res.x) res = vec2(gun, 4.0);
  if (can < res.x) res = vec2(can, 2.0);
  if (core < res.x) res = vec2(core, 3.0);
  return res;
}

vec3 calcNormal(vec3 p){
  const vec2 e = vec2(0.0015, -0.0015);
  return normalize(e.xyy * map(p + e.xyy).x + e.yyx * map(p + e.yyx).x + e.yxy * map(p + e.yxy).x + e.xxx * map(p + e.xxx).x);
}

float softShadow(vec3 ro, vec3 rd){
  float res = 1.0, t = 0.03;
  for (int i = 0; i < 40; i++){
    float h = map(ro + rd * t).x;
    res = min(res, 10.0 * h / t);
    t += clamp(h, 0.02, 0.25);
    if (res < 0.002 || t > 6.0) break;
  }
  return clamp(res, 0.0, 1.0);
}

float calcAO(vec3 p, vec3 n){
  float occ = 0.0, s = 1.0;
  for (int i = 1; i <= 5; i++){
    float h = 0.02 + 0.07 * float(i);
    occ += (h - map(p + n * h).x) * s;
    s *= 0.7;
  }
  return clamp(1.0 - 2.2 * occ, 0.0, 1.0);
}

// ---------- surroundings ----------
vec3 stars(vec3 d, float scale, float dens, float gain){
  vec3 id = floor(d * scale);
  vec3 h = hash33(id);
  if (h.x > dens) return vec3(0.0);
  vec3 sd = normalize(id + 0.25 + 0.5 * hash33(id + 19.7));
  vec3 q = sd * scale - id;
  if (any(lessThan(q, vec3(0.2))) || any(greaterThan(q, vec3(0.8)))) return vec3(0.0);
  vec3 dv = sd - d;
  float sig = 0.7 / (1.9 * uRes.y);
  float b = exp(-dot(dv, dv) / (2.0 * sig * sig));
  return blackbody(mix(3000.0, 15000.0, h.z * h.z)) * b * (pow(h.y, 10.0) * 8.0 + 0.05) * gain;
}

vec3 space(vec3 d){
  vec3 c = vec3(0.0015, 0.002, 0.004);
  float f = fbm(d * 2.5 + 5.0);
  c += mix(vec3(0.05, 0.02, 0.06), vec3(0.02, 0.04, 0.08), f) * smoothstep(0.45, 0.8, f) * 0.5;
  c += stars(d, 70.0, 0.14, 2.0) + stars(d, 140.0, 0.16, 0.8);
  float sd = max(dot(d, SUN), 0.0);
  c += vec3(1.0, 0.92, 0.8) * (pow(sd, 3000.0) * 60.0 + pow(sd, 250.0) * 1.2 + pow(sd, 14.0) * 0.06);
  return c;
}

vec3 background(vec3 ro, vec3 rd){
  vec3 c = space(rd);
  vec3 C = vec3(-16.0, -21.0, -40.0);
  float R = 22.0;
  vec3 oc = ro - C;
  float b = dot(oc, rd);
  float h = b * b - (dot(oc, oc) - R * R);
  if (h > 0.0 && -b - sqrt(h) > 0.0){
    vec3 N = normalize(ro + rd * (-b - sqrt(h)) - C);
    float day = dot(N, SUN);
    float land = fbm(N * 4.0 + 2.0);
    float cloud = fbm(N * vec3(9.0, 14.0, 9.0) + vec3(uTime * 0.004, 0.0, 0.0));
    vec3 surf = mix(vec3(0.015, 0.05, 0.12), vec3(0.16, 0.12, 0.08), smoothstep(0.5, 0.56, land));
    surf = mix(surf, vec3(0.85), smoothstep(0.5, 0.78, cloud) * 0.9);
    vec3 lit = surf * max(day, 0.0) * 2.4;
    lit += vec3(0.002, 0.003, 0.006) * smoothstep(0.55, 0.6, land) * step(day, 0.0) * 40.0 * noise(N * 80.0);
    float fres = pow(1.0 - max(dot(N, -rd), 0.0), 3.0);
    lit += vec3(0.25, 0.5, 1.0) * fres * smoothstep(-0.25, 0.4, day) * 1.6;
    c = lit;
  } else {
    float tc = max(-b, 0.0);
    vec3 cp = ro + rd * tc;
    float dist = length(cp - C);
    if (dist > R){
      float a = exp(-(dist - R) * 1.1);
      c += vec3(0.25, 0.5, 1.0) * a * smoothstep(-0.3, 0.5, dot(normalize(cp - C), SUN)) * 1.4;
    }
  }
  return c;
}

// ---------- materials ----------
float gridLine(vec2 uv){
  vec2 f = abs(fract(uv * vec2(3.0, 2.2)) - 0.5);
  return smoothstep(0.484, 0.494, max(f.x, f.y));
}
float panelLines(vec3 p, vec3 n){
  vec3 w = abs(n); w /= w.x + w.y + w.z;
  return gridLine(p.yz) * w.x + gridLine(p.xz) * w.y + gridLine(p.xy) * w.z;
}

vec3 ggx(vec3 n, vec3 v, vec3 l, vec3 alb, float metal, float rough){
  vec3 h = normalize(v + l);
  float ndl = max(dot(n, l), 0.0), ndv = max(dot(n, v), 1e-3), ndh = max(dot(n, h), 0.0), vdh = max(dot(v, h), 0.0);
  float a = rough * rough, a2 = a * a;
  float dd = ndh * ndh * (a2 - 1.0) + 1.0;
  float D = a2 / (PI * dd * dd);
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float G = ndv / (ndv * (1.0 - k) + k) * ndl / (ndl * (1.0 - k) + k);
  vec3 F0 = mix(vec3(0.04), alb, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - vdh, 5.0);
  vec3 spec = D * G * F / (4.0 * ndv * ndl + 1e-4);
  vec3 kd = (1.0 - F) * (1.0 - metal);
  return (kd * alb / PI + spec) * ndl;
}

vec3 shade(vec3 p, vec3 rd, float mat, mat3 toWorld, mat3 toLocal){
  vec3 n = calcNormal(p);
  vec3 v = -rd;
  vec3 sun = toLocal * SUN;
  vec3 bounceDir = toLocal * normalize(vec3(-0.45, -0.8, -0.35));

  vec3 alb; float metal, rough; vec3 emit = vec3(0.0);
  if (mat < 1.5){
    float cell = hash13(floor(p * vec3(2.5, 3.0, 2.0)));
    alb = vec3(0.05, 0.053, 0.058) * (0.7 + 0.6 * cell);
    float grime = fbm(p * vec3(3.0, 6.0, 3.0) + 7.0);
    alb = mix(alb, vec3(0.055, 0.042, 0.032), smoothstep(0.45, 0.72, grime) * 0.85);
    alb *= 0.8 + 0.35 * noise(vec3(p.x * 30.0, p.y * 30.0, p.z * 1.5));
    float ax = abs(p.x);
    if (ax > 1.75 && ax < 1.95 && p.y < 0.0) alb = mix(alb, vec3(0.22, 0.025, 0.018), 0.85);
    float pl = panelLines(p, n);
    alb *= 1.0 - 0.75 * pl;
    float chip = smoothstep(0.75, 0.79, fbm(p * 16.0 + 3.0));
    metal = mix(0.25, 0.9, chip);
    alb = mix(alb, vec3(0.42, 0.43, 0.45), chip);
    rough = clamp(mix(0.6, 0.42, chip) + pl * 0.3 + grime * 0.08, 0.05, 1.0);
  } else if (mat < 2.5){
    vec2 fuv = vec2(p.x * 4.2, (p.z - 0.72) * 3.0);
    vec2 ff = abs(fract(fuv) - 0.5);
    float frame = smoothstep(0.42, 0.45, max(ff.x, ff.y));
    alb = mix(vec3(0.004, 0.006, 0.01), vec3(0.04), frame);
    metal = mix(0.0, 0.8, frame);
    rough = mix(0.05, 0.45, frame);
    emit = vec3(1.0, 0.5, 0.15) * 0.035 * (1.0 - frame) * (0.5 + 0.5 * noise(p * 20.0));
  } else if (mat < 3.5){
    return vec3(0.55, 0.75, 1.6) * (4.0 + 6.0 * uThrust) * (0.9 + 0.1 * sin(uTime * 60.0));
  } else {
    alb = vec3(0.05, 0.05, 0.055) * (0.8 + 0.4 * noise(p * 12.0));
    metal = 0.85; rough = 0.38 + 0.2 * noise(p * 6.0 + 2.0);
  }

  float sh = softShadow(p + n * 0.01, sun);
  float ao = calcAO(p, n);
  vec3 col = ggx(n, v, sun, alb, metal, rough) * vec3(1.0, 0.94, 0.86) * 6.0 * sh;
  col += ggx(n, v, bounceDir, alb, metal, max(rough, 0.4)) * vec3(0.2, 0.38, 0.75) * 1.4 * ao;
  col += alb * vec3(0.02, 0.025, 0.04) * ao;

  // reflections of space, the planet and the sun
  vec3 r = reflect(rd, n);
  float ndv = max(dot(n, v), 0.0);
  vec3 F0 = mix(vec3(0.04), alb, metal);
  vec3 F = F0 + (1.0 - F0) * pow(1.0 - ndv, 5.0);
  vec3 env = background(uShipPos + toWorld * p, toWorld * r);
  col += env * F * (1.0 - rough) * (1.0 - rough) * ao * (mat > 1.5 && mat < 2.5 ? 0.6 : 1.0);

  // engine light spilling onto the hull
  vec3 nl = vec3(abs(p.x) - 0.82, p.y + 0.04, p.z + 2.0);
  col += alb * vec3(0.4, 0.6, 1.2) * uThrust * 1.5 / (1.0 + 30.0 * dot(nl, nl)) * max(-n.z, 0.0);

  return col + emit;
}

float glowPoint(vec3 ro, vec3 rd, vec3 P, float tMax, float w){
  vec3 v = P - ro;
  float t = dot(v, rd);
  if (t < 0.0 || t > tMax) return 0.0;
  float d2 = max(dot(v, v) - t * t, 0.0);
  return exp(-d2 / (w * w));
}

vec3 effects(vec3 ro, vec3 rd, float tMax){
  vec3 c = vec3(0.0);
  float fl = 0.85 + 0.15 * sin(uTime * 47.0) * sin(uTime * 31.0);
  for (int s = 0; s < 2; s++){
    float side = s == 0 ? -1.0 : 1.0;
    for (int k = 0; k < 14; k++){
      float f = float(k) / 13.0;
      vec3 P = vec3(side * 0.82, -0.04, -1.98 - f * (0.6 + 2.4 * uThrust));
      float w = 0.07 + 0.16 * f;
      c += glowPoint(ro, rd, P, tMax, w) * pow(1.0 - f, 2.0) * mix(vec3(0.7, 0.85, 1.6), vec3(0.25, 0.35, 1.0), f);
    }
  }
  c *= 0.22 * uThrust * fl;
  // navigation lights at the wing tips, blinking
  float blink = step(0.9, fract(uTime * 0.7));
  c += glowPoint(ro, rd, vec3(-2.64, -0.5, -1.72), tMax, 0.035) * vec3(3.0, 0.15, 0.1) * (0.4 + 2.5 * blink);
  c += glowPoint(ro, rd, vec3(2.64, -0.5, -1.72), tMax, 0.035) * vec3(0.1, 3.0, 0.4) * (0.4 + 2.5 * blink);
  return c;
}

void main(){
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 ro = uCamPos;
  vec3 fw = normalize(uCamTarget - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  vec3 rd = normalize(fw * 1.9 + uv.x * rt + uv.y * up);

  mat3 toLocal = transpose(uShipRot);
  vec3 lro = toLocal * (ro - uShipPos);
  vec3 lrd = toLocal * rd;

  vec3 col = background(ro, rd);
  float tHit = 1e9;
  float mat = 0.0;

  float b = dot(lro, lrd);
  float h = b * b - (dot(lro, lro) - 3.3 * 3.3);
  if (h > 0.0){
    float sq = sqrt(h);
    float t = max(-b - sq, 0.0);
    float tEnd = -b + sq;
    for (int i = 0; i < 160; i++){
      vec2 m = map(lro + lrd * t);
      if (m.x < 0.0008 * t){ tHit = t; mat = m.y; break; }
      t += m.x * 0.8;
      if (t > tEnd) break;
    }
  }
  if (tHit < 1e8) col = shade(lro + lrd * tHit, lrd, mat, uShipRot, toLocal);
  col += effects(lro, lrd, tHit);
  o = vec4(col, 1.0);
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
  c *= smoothstep(0.5, 1.5, l);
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
uniform float uTime;
vec3 aces(vec3 x){ return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main(){
  vec3 c = texture(uScene, vUv).rgb + texture(uBloom, vUv).rgb * 0.8;
  c = aces(c * 1.1);
  vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.9;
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

  const shipProg = program(FULL_VS, SHIP_FS);
  const brightProg = program(FULL_VS, BRIGHT_FS);
  const blurProg = program(FULL_VS, BLUR_FS);
  const compProg = program(FULL_VS, COMPOSITE_FS);
  const emptyVao = gl.createVertexArray();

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
    if (!scale) scale = Math.min(1, Math.sqrt(900000 / (cw * ch)));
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

  const smooth = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ship rotation (column-major mat3): yaw, then pitch, then roll
  function rotation(yaw, pitch, roll) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);
    const cr = Math.cos(roll), sr = Math.sin(roll);
    const Ry = [cy, 0, -sy, 0, 1, 0, sy, 0, cy];
    const Rx = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
    const Rz = [cr, sr, 0, -sr, cr, 0, 0, 0, 1];
    const mul = (a, b) => {
      const r = new Array(9);
      for (let c = 0; c < 3; c++)
        for (let rr = 0; rr < 3; rr++)
          r[c * 3 + rr] = a[rr] * b[c * 3] + a[3 + rr] * b[c * 3 + 1] + a[6 + rr] * b[c * 3 + 2];
      return r;
    };
    return new Float32Array(mul(Ry, mul(Rx, Rz)));
  }

  // drag to orbit
  let goalYaw = 0, goalPitch = 0, orbitYaw = 0, orbitPitch = 0;
  let dragging = false, dragX = 0, dragY = 0;
  canvas.addEventListener("pointerdown", (e) => {
    dragging = true;
    dragX = e.clientX;
    dragY = e.clientY;
    canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragging) return;
    goalYaw -= (e.clientX - dragX) * 0.006;
    goalPitch = Math.min(0.9, Math.max(-0.6, goalPitch + (e.clientY - dragY) * 0.004));
    dragX = e.clientX;
    dragY = e.clientY;
  });
  const endDrag = () => { dragging = false; };
  canvas.addEventListener("pointerup", endDrag);
  canvas.addEventListener("pointercancel", endDrag);

  let running = false, last = 0, time = 0, prog = 0;
  let frameAvg = 16, lastTune = 0;

  function readScroll() {
    const rect = section.getBoundingClientRect();
    const vh = window.innerHeight;
    const enter = Math.min(1, Math.max(0, 1 - rect.top / vh));
    const e = 1 - Math.pow(1 - enter, 3);
    if (frameEl) {
      frameEl.style.transform = `scale(${0.8 + 0.2 * e})`;
      frameEl.style.borderRadius = `${28 * (1 - e)}px`;
      frameEl.style.opacity = String(0.25 + 0.75 * e);
    }
    return Math.min(1, Math.max(0, -rect.top / Math.max(1, rect.height - vh)));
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

    frameAvg += (dt * 1000 - frameAvg) * 0.05;
    if (now - lastTune > 1500 && dt > 0) {
      lastTune = now;
      if (frameAvg > 26 && scale > 0.45) {
        scale = Math.max(0.45, scale * 0.9);
        resize();
      } else if (frameAvg < 13 && scale < 1) {
        scale = Math.min(1, scale * 1.1);
        resize();
      }
    }

    prog += (readScroll() - prog) * Math.min(1, dt * 6);
    const p = prog;
    if (hintEl) hintEl.style.opacity = String(1 - smooth(0.02, 0.08, p));

    // camera sweeps from the front quarter, along the side, to behind the ship
    const k = Math.min(1, dt * 5);
    orbitYaw += (goalYaw - orbitYaw) * k;
    orbitPitch += (goalPitch - orbitPitch) * k;
    const sweep = smooth(0.0, 0.8, p);
    const leave = smooth(0.8, 1.0, p);
    const theta = 0.75 + sweep * (Math.PI - 0.55) + orbitYaw * (1 - leave);
    const phi = 0.22 + Math.sin(sweep * Math.PI) * 0.12 - sweep * 0.08 + orbitPitch * (1 - leave);
    const r = 8.6 - Math.sin(sweep * Math.PI) * 1.5;

    const thrust = 0.35 + 0.25 * smooth(0.5, 0.8, p) + 2.4 * leave;
    const shipZ = leave * leave * leave * 70;
    const bob = Math.sin(time * 0.8) * 0.06 * (1 - leave);
    const shipPos = [0, bob, shipZ];
    const rot = rotation(Math.sin(time * 0.3) * 0.03, Math.sin(time * 0.6) * 0.025 - leave * 0.04, Math.sin(time * 0.5) * 0.05);

    const cam = [Math.sin(theta) * Math.cos(phi) * r, Math.sin(phi) * r, Math.cos(theta) * Math.cos(phi) * r];
    const target = [0, 0, shipZ * 0.25];

    pass(shipProg, scene);
    gl.uniform2f(shipProg.u.uRes, scene.w, scene.h);
    gl.uniform1f(shipProg.u.uTime, time);
    gl.uniform1f(shipProg.u.uThrust, thrust);
    gl.uniform3fv(shipProg.u.uCamPos, cam);
    gl.uniform3fv(shipProg.u.uCamTarget, target);
    gl.uniform3fv(shipProg.u.uShipPos, shipPos);
    gl.uniformMatrix3fv(shipProg.u.uShipRot, false, rot);
    drawFull();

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

    pass(compProg, null);
    bindTex(0, scene.t);
    bindTex(1, bloomA.t);
    gl.uniform1i(compProg.u.uScene, 0);
    gl.uniform1i(compProg.u.uBloom, 1);
    gl.uniform1f(compProg.u.uTime, time);
    drawFull();
  }

  function start() {
    if (running) return;
    running = true;
    last = 0;
    requestAnimationFrame(frame);
  }
  const stop = () => { running = false; };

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
