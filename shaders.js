// =====================================================================
//  Shaders GLSL (WebGL) usados por sketch.js
// =====================================================================

// ---------------------------------------------------------------------
// Quad a pantalla completa: el rect() de p5 tiene vértices en [0,1],
// así que los llevamos a coordenadas de clip [-1,1].
// ---------------------------------------------------------------------
const QUAD_VERT = `
precision highp float;
attribute vec3 aPosition;
void main() {
  vec4 p = vec4(aPosition, 1.0);
  p.xy = p.xy * 2.0 - 1.0;
  gl_Position = p;
}`;

// ---------------------------------------------------------------------
// Paso de simulación Gray-Scott (Karl Sims, "Reaction-Diffusion Tutorial")
//   A' = A + (Da ∇²A − A·B² + f·(1 − A)) Δt
//   B' = B + (Db ∇²B + A·B² − (k + f)·B) Δt
// Canal R = químico A, canal G = químico B. Bordes toroidales (fract),
// por eso la textura resultante se puede repetir sin costuras.
// ---------------------------------------------------------------------
const SIM_FRAG = `
precision highp float;
uniform sampler2D uState;
uniform vec2  uRes;
uniform float uDa, uDb, uFeed, uKill, uDt;
uniform vec3  uBrush;     // xy = centro (uv), z = radio (uv)
uniform float uBrushOn;

vec2 S(vec2 off) {
  return texture2D(uState, fract((gl_FragCoord.xy + off) / uRes)).rg;
}

void main() {
  vec2 c = S(vec2(0.0));
  // Laplaciano 3x3: centro -1, vecinos 0.2, diagonales 0.05
  vec2 lap = -c
    + 0.20 * (S(vec2( 1.0, 0.0)) + S(vec2(-1.0, 0.0)) + S(vec2(0.0, 1.0)) + S(vec2(0.0,-1.0)))
    + 0.05 * (S(vec2( 1.0, 1.0)) + S(vec2(-1.0, 1.0)) + S(vec2(1.0,-1.0)) + S(vec2(-1.0,-1.0)));

  float a = c.r;
  float b = c.g;
  float abb = a * b * b;
  float na = a + (uDa * lap.r - abb + uFeed * (1.0 - a)) * uDt;
  float nb = b + (uDb * lap.g + abb - (uKill + uFeed) * b) * uDt;

  if (uBrushOn > 0.5) {
    vec2 uv = gl_FragCoord.xy / uRes;
    vec2 d = abs(uv - uBrush.xy);
    d = min(d, 1.0 - d);              // distancia en el toro
    if (length(d) < uBrush.z) nb = 1.0;
  }

  gl_FragColor = vec4(clamp(na, 0.0, 1.0), clamp(nb, 0.0, 1.0), 0.0, 1.0);
}`;

// ---------------------------------------------------------------------
// Estado inicial: A = 1 en todas partes, B = 1 en las "semillas".
// ---------------------------------------------------------------------
const SEED_FRAG = `
precision highp float;
uniform vec2  uRes;
uniform float uSeed;
uniform float uMode;   // 0 = puntos, 1 = ruido, 2 = centro, 3 = líneas

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed * 17.13) * 43758.5453);
}

void main() {
  vec2 px = gl_FragCoord.xy;
  vec2 uv = px / uRes;
  float b = 0.0;

  if (uMode < 0.5) {                       // puntos aleatorios
    float cs = 22.0;
    vec2 cell = floor(px / cs);
    vec2 f = px - cell * cs;
    vec2 ctr = 5.0 + (cs - 10.0) * vec2(hash(cell + 3.1), hash(cell + 7.7));
    if (hash(cell) > 0.6 && length(f - ctr) < 3.0) b = 1.0;
  } else if (uMode < 1.5) {                // ruido
    b = step(0.86, hash(floor(px / 3.0)));
  } else if (uMode < 2.5) {                // círculo en el centro
    if (length(uv - 0.5) < 0.05) b = 1.0;
  } else {                                 // líneas
    if (abs(fract(uv.x * 6.0 + 0.15 * sin(uv.y * 12.566)) - 0.5) < 0.02) b = 1.0;
  }
  gl_FragColor = vec4(1.0, b, 0.0, 1.0);
}`;

// ---------------------------------------------------------------------
// Bloque común: muestrea la textura de reacción-difusión (bilineal manual,
// porque la textura flotante usa filtrado NEAREST) y la convierte en color.
// ---------------------------------------------------------------------
const RD_COLOR_GLSL = `
uniform sampler2D uRD;
uniform vec2  uRDRes;
uniform vec3  uColA;       // color de fondo  (A alto)
uniform vec3  uColB;       // color del patrón (B alto)
uniform float uThreshold;
uniform float uSoftness;

vec2 rdTexel(vec2 i) {
  return texture2D(uRD, fract((i + 0.5) / uRDRes)).rg;
}

vec2 rdSample(vec2 uv) {
  vec2 p = uv * uRDRes - 0.5;
  vec2 i = floor(p);
  vec2 f = p - i;
  vec2 a = mix(rdTexel(i),               rdTexel(i + vec2(1.0, 0.0)), f.x);
  vec2 b = mix(rdTexel(i + vec2(0.0, 1.0)), rdTexel(i + vec2(1.0, 1.0)), f.x);
  return mix(a, b, f.y);
}

// t = 1 → fondo, t = 0 → patrón
float rdMask(vec2 uv) {
  vec2 s = rdSample(uv);
  float v = s.r - s.g;
  return smoothstep(uThreshold - uSoftness, uThreshold + uSoftness, v);
}
`;

// ---------------------------------------------------------------------
// Vista previa 2D de la textura (HUD y exportación a PNG)
// ---------------------------------------------------------------------
const TEX_VERT = `
precision highp float;
attribute vec3 aPosition;
attribute vec2 aTexCoord;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
varying vec2 vTexCoord;
void main() {
  vTexCoord = aTexCoord;
  gl_Position = uProjectionMatrix * uModelViewMatrix * vec4(aPosition, 1.0);
}`;

const PREVIEW_FRAG = `
precision highp float;
varying vec2 vTexCoord;
${RD_COLOR_GLSL}
void main() {
  vec2 uv = vec2(vTexCoord.x, 1.0 - vTexCoord.y);   // v = 0 abajo (convención OBJ)
  float t = rdMask(uv);
  gl_FragColor = vec4(mix(uColB, uColA, t), 1.0);
}`;

// ---------------------------------------------------------------------
// Modelo de iluminación de Phong (por fragmento)
//   I = ka·Ia·C + kd·(N·L)·Il·C + ks·(R·V)^n·Il
// Todo se calcula en espacio de cámara.
// ---------------------------------------------------------------------
const PHONG_VERT = `
precision highp float;
attribute vec3 aPosition;
attribute vec3 aNormal;
attribute vec2 aTexCoord;
uniform mat4 uModelViewMatrix;
uniform mat4 uProjectionMatrix;
uniform mat3 uNormalMatrix;
varying vec3 vPos;
varying vec3 vN;
varying vec2 vUV;
void main() {
  vec4 p = uModelViewMatrix * vec4(aPosition, 1.0);
  vPos = p.xyz;
  vN   = normalize(uNormalMatrix * aNormal);
  vUV  = aTexCoord;
  gl_Position = uProjectionMatrix * p;
}`;

const PHONG_FRAG = `
precision highp float;
varying vec3 vPos;
varying vec3 vN;
varying vec2 vUV;

${RD_COLOR_GLSL}

uniform sampler2D uTex;      // textura original de la parte
uniform float uApply;        // 1 = esta parte recibe el patrón de Turing
uniform float uMode;         // 0 reemplazar, 1 manchas sobre original, 2 multiplicar
uniform float uScale;        // repeticiones del patrón por mosaico UV

uniform vec3  uLightPos;     // posición de la luz (espacio de cámara)
uniform vec3  uLightCol;
uniform vec3  uAmbientCol;
uniform float uKa, uKd, uKs, uShininess;
uniform vec3  uUse;          // activar (ambiente, difusa, especular)

void main() {
  // Los UV de Mario están en mosaicos (u = 0..8); fract() lleva cada uno a [0,1]
  vec2 tuv = fract(vUV);
  vec3 orig = texture2D(uTex, vec2(tuv.x, 1.0 - tuv.y)).rgb;

  vec3 base = orig;
  if (uApply > 0.5) {
    float t = rdMask(fract(vUV * uScale));
    vec3 rd = mix(uColB, uColA, t);
    if (uMode < 0.5)      base = rd;                          // reemplazar
    else if (uMode < 1.5) base = mix(uColB, orig, t);         // manchas sobre original
    else                  base = orig * rd * 1.6;             // multiplicar
  }

  vec3 N = normalize(vN);
  vec3 L = normalize(uLightPos - vPos);
  vec3 V = normalize(-vPos);
  vec3 R = reflect(-L, N);

  float diff = max(dot(N, L), 0.0);
  float spec = diff > 0.0 ? pow(max(dot(R, V), 0.0), uShininess) : 0.0;

  vec3 ambient  = uKa * uAmbientCol * base;
  vec3 diffuse  = uKd * diff * uLightCol * base;
  vec3 specular = uKs * spec * uLightCol;

  vec3 col = uUse.x * ambient + uUse.y * diffuse + uUse.z * specular;
  gl_FragColor = vec4(col, 1.0);
}`;
