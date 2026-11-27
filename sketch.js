// =====================================================================
//  Taller 4 — Modelo de reacción-difusión de Turing (Gray-Scott) sobre Mario
//  p5.js 1.11 · WEBGL
//
//  1. Se simula Gray-Scott en la GPU con dos framebuffers flotantes (ping-pong).
//  2. La textura resultante se aplica al OBJ usando sus coordenadas UV.
//  3. El modelo se ilumina con un shader de Phong propio.
//  4. El panel lateral permite personalizar patrón, colores e iluminación.
// =====================================================================

// Cada sub-malla del OBJ ("o submesh_N") con su textura original.
// El mapeo se obtuvo comparando el layout UV de cada sub-malla con las imágenes.
const PARTS = [
  { name: 'Gorra',         tex: 'textures/0x3b7d69bc.png', apply: true  },
  { name: 'Pelo y bigote', tex: 'textures/0x39b36443.png', apply: true  },
  { name: 'Guantes',       tex: 'textures/0x4c506d2f.png', apply: true  },
  { name: 'Ojos',          tex: 'textures/0x95852189.png', apply: false },
  { name: 'Overol',        tex: 'textures/0xbc4e9ae5.png', apply: true  },
  { name: 'Camisa',        tex: 'textures/0x96b71089.png', apply: true  },
  { name: 'Zapatos',       tex: 'textures/0x54faa61.png',  apply: true  },
  { name: 'Cara y piel',   tex: 'textures/0x73e72eb1.png', apply: false },
];

// Parámetros (f, k) clásicos de Gray-Scott
const PATTERNS = [
  { name: 'Manchas',    feed: 0.0367, kill: 0.0649, seed: 0 },
  { name: 'Laberinto',  feed: 0.0545, kill: 0.0620, seed: 0 },
  { name: 'Gusanos',    feed: 0.0780, kill: 0.0610, seed: 1 },
  { name: 'Agujeros',   feed: 0.0390, kill: 0.0580, seed: 1 },
  { name: 'Ondas',      feed: 0.0220, kill: 0.0510, seed: 2 },
  { name: 'Rayas',      feed: 0.0370, kill: 0.0600, seed: 3 },
];

// Paletas inspiradas en animales: [fondo, patrón]
const PALETTES = [
  { name: 'Leopardo', a: '#e4ad5e', b: '#3a2312' },
  { name: 'Cebra',    a: '#f3efe6', b: '#141414' },
  { name: 'Tigre',    a: '#ea7a1f', b: '#1a110b' },
  { name: 'Jirafa',   a: '#f2e2bd', b: '#9b4f22' },
  { name: 'Rana',     a: '#2a7de1', b: '#0b0b14' },
  { name: 'Mario',    a: '#d8262b', b: '#1f3fae' },
];

const PANEL_W = 330;
const HUD_MARGIN = 16;

// --- estado global ----------------------------------------------------
let objLines;
let partTex = [];
let partGeom = [];

let simShader, seedShader, previewShader, phongShader;
let simA, simB;
let simRes = 256;
let seedCount = 0;

let cam3d, hudCam;
let canvasEl;
let paused = false;
let modelAngle = 0;
let lightAngle = 0.6;

let pressOnCanvas = false;
let pressOnHUD = false;

const ui = {};

// =====================================================================
function preload() {
  objLines = loadStrings('source/Mario.obj');
  partTex = PARTS.map(p => loadImage(p.tex));
}

function setup() {
  const { w, h } = canvasSize();
  const c = createCanvas(w, h, WEBGL);
  c.parent('canvas-wrap');
  canvasEl = c.elt;
  pixelDensity(Math.min(2, displayDensity()));

  // El orden importa: createCamera() deja activa la última creada.
  hudCam = createCamera();
  cam3d = createCamera();
  resetView();

  simShader     = createShader(QUAD_VERT, SIM_FRAG);
  seedShader    = createShader(QUAD_VERT, SEED_FRAG);
  previewShader = createShader(TEX_VERT, PREVIEW_FRAG);
  phongShader   = createShader(PHONG_VERT, PHONG_FRAG);

  buildModel();
  buildUI();
  createSim(simRes);
  reseed();

  document.getElementById('loading').remove();
}

// =====================================================================
//  OBJ: lector propio que separa cada objeto ("o ...") en su p5.Geometry
// =====================================================================
function parseOBJ(lines) {
  const P = [], T = [], N = [], groups = [];
  let g = null;
  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('v ')) {
      const p = line.split(/\s+/); P.push([+p[1], +p[2], +p[3]]);
    } else if (line.startsWith('vt ')) {
      const p = line.split(/\s+/); T.push([+p[1], +p[2]]);
    } else if (line.startsWith('vn ')) {
      const p = line.split(/\s+/); N.push([+p[1], +p[2], +p[3]]);
    } else if (line.startsWith('o ')) {
      g = { name: line.slice(2), faces: [] }; groups.push(g);
    } else if (line.startsWith('f ')) {
      if (!g) { g = { name: 'default', faces: [] }; groups.push(g); }
      const p = line.split(/\s+/).slice(1);
      for (let i = 1; i + 1 < p.length; i++) g.faces.push(p[0], p[i], p[i + 1]); // abanico
    }
  }
  return { P, T, N, groups };
}

function buildModel() {
  const obj = parseOBJ(objLines);
  objLines = null;

  // Centrar y escalar para que mida ~430 px de alto
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const v of obj.P) for (let i = 0; i < 3; i++) { min[i] = Math.min(min[i], v[i]); max[i] = Math.max(max[i], v[i]); }
  const ctr = min.map((m, i) => (m + max[i]) / 2);
  const s = 430 / (max[1] - min[1]);
  const idx = (i, n) => (i < 0 ? n + i : i - 1);

  partGeom = obj.groups.map((grp, gi) => {
    const geom = new p5.Geometry();
    geom.gid = 'mario-part-' + gi;          // clave única para el caché de buffers de p5
    const map = new Map();
    let tri = [];
    const hasN = obj.N.length > 0;
    for (const key of grp.faces) {
      let id = map.get(key);
      if (id === undefined) {
        const [vi, ti, ni] = key.split('/').map(x => (x ? parseInt(x) : NaN));
        const v = obj.P[idx(vi, obj.P.length)];
        // p5 tiene el eje Y hacia abajo: invertimos Y (posición y normal)
        geom.vertices.push(createVector((v[0] - ctr[0]) * s, -(v[1] - ctr[1]) * s, (v[2] - ctr[2]) * s));
        if (!isNaN(ti)) { const t = obj.T[idx(ti, obj.T.length)]; geom.uvs.push(t[0], t[1]); }
        else geom.uvs.push(0, 0);
        if (hasN && !isNaN(ni)) { const n = obj.N[idx(ni, obj.N.length)]; geom.vertexNormals.push(createVector(n[0], -n[1], n[2])); }
        id = geom.vertices.length - 1;
        map.set(key, id);
      }
      tri.push(id);
      if (tri.length === 3) { geom.faces.push(tri); tri = []; }
    }
    if (geom.vertexNormals.length !== geom.vertices.length) {
      geom.vertexNormals = [];
      geom.computeNormals();
    }
    return geom;
  });
}

// =====================================================================
//  Simulación de reacción-difusión en la GPU
// =====================================================================
function createSim(n) {
  if (simA) { simA.remove(); simB.remove(); }
  simRes = n;
  const opts = { width: n, height: n, density: 1, format: FLOAT, depth: false, antialias: false, textureFiltering: NEAREST };
  simA = createFramebuffer(opts);
  simB = createFramebuffer(opts);
}

function reseed() {
  seedCount++;
  simA.begin();
  shader(seedShader);
  seedShader.setUniform('uRes', [simRes, simRes]);
  seedShader.setUniform('uSeed', seedCount + random(1000));
  seedShader.setUniform('uMode', +ui.seedSel.value());
  noStroke();
  rect(0, 0, 1, 1);
  simA.end();
  resetShader();
}

function stepSim(iterations, brush) {
  for (let i = 0; i < iterations; i++) {
    simB.begin();
    shader(simShader);
    simShader.setUniform('uState', simA);
    simShader.setUniform('uRes', [simRes, simRes]);
    simShader.setUniform('uDa', ui.da.value());
    simShader.setUniform('uDb', ui.db.value());
    simShader.setUniform('uFeed', ui.feed.value());
    simShader.setUniform('uKill', ui.kill.value());
    simShader.setUniform('uDt', paused ? 0.0 : 1.0);
    simShader.setUniform('uBrushOn', brush ? 1 : 0);
    simShader.setUniform('uBrush', brush ? brush : [0, 0, 0]);
    noStroke();
    rect(0, 0, 1, 1);
    simB.end();
    [simA, simB] = [simB, simA];
  }
  resetShader();
}

function setRDUniforms(sh) {
  sh.setUniform('uRD', simA);
  sh.setUniform('uRDRes', [simRes, simRes]);
  sh.setUniform('uColA', hexToVec(ui.colA.value()));
  sh.setUniform('uColB', hexToVec(ui.colB.value()));
  sh.setUniform('uThreshold', ui.threshold.value());
  sh.setUniform('uSoftness', ui.softness.value());
}

// =====================================================================
function draw() {
  const brush = brushUV();
  if (!paused) stepSim(ui.iters.value(), brush);
  else if (brush) stepSim(1, brush);

  background(24, 26, 33);

  // ---- cámara orbital (solo si el mouse está sobre el modelo) ----
  const inCanvas = mouseX >= 0 && mouseY >= 0 && mouseX < width && mouseY < height;
  const dragOK = !mouseIsPressed || (pressOnCanvas && !pressOnHUD);
  if (inCanvas && dragOK && !(ui.showHUD.checked() && overHUD() && !mouseIsPressed)) {
    orbitControl(1.2, 1.2, 0.25);
  } else if (p5.instance) {
    p5.instance._mouseWheelDeltaY = 0;
  }

  if (ui.autoRotate.checked()) modelAngle += 0.006;
  if (ui.lightMove.checked()) {
    lightAngle = (lightAngle + 0.012) % TWO_PI;
    ui.lightAng.value(degrees(lightAngle));
  } else {
    lightAngle = radians(ui.lightAng.value());
  }

  // Luz en coordenadas de mundo → coordenadas de cámara
  const R = 380;
  const lightWorld = [R * sin(lightAngle), -ui.lightH.value(), R * cos(lightAngle)];
  const lightView = toView(cam3d, lightWorld);

  // ---- Mario con Phong ----
  noStroke();
  shader(phongShader);
  setRDUniforms(phongShader);
  phongShader.setUniform('uMode', +ui.mode.value());
  phongShader.setUniform('uScale', ui.scale.value());
  phongShader.setUniform('uLightPos', lightView);
  phongShader.setUniform('uLightCol', hexToVec(ui.lightCol.value()));
  phongShader.setUniform('uAmbientCol', hexToVec(ui.ambCol.value()));
  phongShader.setUniform('uKa', ui.ka.value());
  phongShader.setUniform('uKd', ui.kd.value());
  phongShader.setUniform('uKs', ui.ks.value());
  phongShader.setUniform('uShininess', ui.shin.value());
  phongShader.setUniform('uUse', [ui.useA.checked() ? 1 : 0, ui.useD.checked() ? 1 : 0, ui.useS.checked() ? 1 : 0]);

  push();
  rotateY(modelAngle);
  for (let i = 0; i < partGeom.length; i++) {
    // p5 desvincula las texturas tras cada model(): hay que volver a asignarlas
    phongShader.setUniform('uRD', simA);
    phongShader.setUniform('uTex', partTex[i % partTex.length]);
    phongShader.setUniform('uApply', ui.parts[i] && ui.parts[i].checked() ? 1 : 0);
    model(partGeom[i]);
  }
  pop();
  resetShader();

  // ---- marcador de la fuente de luz ----
  if (ui.showLight.checked()) {
    push();
    translate(...lightWorld);
    fill(ui.lightCol.value());
    sphere(9, 12, 8);
    pop();
  }

  if (ui.showHUD.checked()) drawHUD();
}

// Transforma un punto de mundo a espacio de cámara usando la matriz de vista
function toView(cam, p) {
  const m = cam.cameraMatrix.mat4;
  return [
    m[0] * p[0] + m[4] * p[1] + m[8]  * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9]  * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
}

// =====================================================================
//  Vista previa 2D de la textura (abajo a la izquierda). Se puede pintar.
// =====================================================================
function hudRect() {
  const s = Math.min(210, Math.floor(Math.min(width, height) * 0.32));
  return { x: HUD_MARGIN, y: height - HUD_MARGIN - s, s };
}
function overHUD() {
  const r = hudRect();
  return mouseX >= r.x && mouseX <= r.x + r.s && mouseY >= r.y && mouseY <= r.y + r.s;
}

function drawHUD() {
  const r = hudRect();
  const label = document.getElementById('hud-label');
  label.style.left = r.x + 'px';
  label.style.top = (r.y - 22) + 'px';

  drawingContext.clear(drawingContext.DEPTH_BUFFER_BIT);
  setCamera(hudCam);
  push();
  noStroke();
  shader(previewShader);
  setRDUniforms(previewShader);
  rect(r.x - width / 2, r.y - height / 2, r.s, r.s);
  resetShader();
  noFill();
  stroke(255, 160);
  strokeWeight(1);
  rect(r.x - width / 2, r.y - height / 2, r.s, r.s);
  pop();
  setCamera(cam3d);
}

function brushUV() {
  if (!ui.showHUD.checked() || !mouseIsPressed || !pressOnHUD || !overHUD()) return null;
  const r = hudRect();
  const u = (mouseX - r.x) / r.s;
  const v = 1 - (mouseY - r.y) / r.s;
  return [u, v, ui.brush.value() / simRes];
}

function mousePressed(e) {
  pressOnCanvas = !!e && e.target === canvasEl;
  pressOnHUD = pressOnCanvas && ui.showHUD.checked() && overHUD();
}
function mouseReleased() { pressOnCanvas = false; pressOnHUD = false; }

// =====================================================================
//  Exportar
// =====================================================================
function exportTexture() {
  const n = 1024;
  const fb = createFramebuffer({ width: n, height: n, density: 1, depth: false });
  fb.begin();
  clear();
  noStroke();
  shader(previewShader);
  setRDUniforms(previewShader);
  rect(-n / 2, -n / 2, n, n);
  fb.end();
  resetShader();
  const img = fb.get();
  img.save('textura_turing', 'png');
  fb.remove();
}

// =====================================================================
//  Interfaz
// =====================================================================
function buildUI() {
  const panel = select('#panel');

  // ---------- Patrón ----------
  const secP = section(panel, 'Patrón de Turing (Gray-Scott)');
  const pg = createDiv().parent(secP).class('btn-grid');
  for (const p of PATTERNS) {
    createButton(p.name).parent(pg).mousePressed(() => applyPattern(p));
  }
  ui.feed = slider(secP, 'Alimentación f', 0.005, 0.1, 0.0367, 0.0001, v => v.toFixed(4));
  ui.kill = slider(secP, 'Eliminación k', 0.04, 0.075, 0.0649, 0.0001, v => v.toFixed(4));
  ui.da = slider(secP, 'Difusión A (Da)', 0.3, 1.2, 1.0, 0.01, v => v.toFixed(2));
  ui.db = slider(secP, 'Difusión B (Db)', 0.1, 0.7, 0.5, 0.01, v => v.toFixed(2));
  ui.iters = slider(secP, 'Velocidad (pasos/frame)', 1, 40, 16, 1, v => v);

  const r1 = createDiv().parent(secP).class('row2');
  labeled(r1, 'Semilla', ui.seedSel = createSelect());
  [['Puntos', 0], ['Ruido', 1], ['Centro', 2], ['Líneas', 3]].forEach(([n, v]) => ui.seedSel.option(n, v));
  labeled(r1, 'Tamaño de celda', ui.resSel = createSelect());
  [['Grande (128)', 128], ['Medio (256)', 256], ['Fino (512)', 512]].forEach(([n, v]) => ui.resSel.option(n, v));
  ui.resSel.selected('256');
  ui.resSel.changed(() => { createSim(+ui.resSel.value()); reseed(); });

  const bg = createDiv().parent(secP).class('btn-grid');
  createButton('↻ Reiniciar').parent(bg).mousePressed(reseed);
  ui.pauseBtn = createButton('❚❚ Pausar').parent(bg).mousePressed(togglePause);
  ui.scale = slider(secP, 'Repeticiones en el modelo', 1, 4, 1, 1, v => v + '×');
  ui.brush = slider(secP, 'Pincel (pinta en la textura 2D)', 2, 30, 8, 1, v => v + ' px');

  // ---------- Color ----------
  const secC = section(panel, 'Color y aplicación');
  const cg = createDiv().parent(secC).class('btn-grid');
  for (const p of PALETTES) {
    const b = createButton(p.name).parent(cg).mousePressed(() => { ui.colA.value(p.a); ui.colB.value(p.b); });
    b.style('background', `linear-gradient(90deg, ${p.a} 50%, ${p.b} 50%)`);
    b.class('swatch');
  }
  const r2 = createDiv().parent(secC).class('row2');
  labeled(r2, 'Fondo', ui.colA = createColorPicker(PALETTES[0].a));
  labeled(r2, 'Patrón', ui.colB = createColorPicker(PALETTES[0].b));
  createButton('⇄ Invertir colores').parent(secC).class('wide').mousePressed(() => {
    const a = ui.colA.value(); ui.colA.value(ui.colB.value()); ui.colB.value(a);
  });
  ui.threshold = slider(secC, 'Umbral', 0.1, 0.9, 0.5, 0.01, v => v.toFixed(2));
  ui.softness = slider(secC, 'Suavidad del borde', 0.01, 0.4, 0.12, 0.01, v => v.toFixed(2));

  labeled(secC, 'Modo de aplicación', ui.mode = createSelect());
  ui.mode.option('Reemplazar textura', 0);
  ui.mode.option('Manchas sobre la textura original', 1);
  ui.mode.option('Multiplicar con la original', 2);

  createDiv('Partes con patrón').parent(secC).class('sublabel');
  const pgrid = createDiv().parent(secC).class('check-grid');
  ui.parts = PARTS.map(p => createCheckbox(p.name, p.apply).parent(pgrid));

  // ---------- Phong ----------
  const secL = section(panel, 'Iluminación de Phong');
  const cr = createDiv().parent(secL).class('check-grid');
  ui.useA = createCheckbox('Ambiente', true).parent(cr);
  ui.useD = createCheckbox('Difusa', true).parent(cr);
  ui.useS = createCheckbox('Especular', true).parent(cr);
  ui.ka = slider(secL, 'ka (ambiente)', 0, 1, 0.25, 0.01, v => v.toFixed(2));
  ui.kd = slider(secL, 'kd (difusa)', 0, 1.5, 0.9, 0.01, v => v.toFixed(2));
  ui.ks = slider(secL, 'ks (especular)', 0, 1.5, 0.45, 0.01, v => v.toFixed(2));
  ui.shin = slider(secL, 'n (brillo)', 1, 200, 32, 1, v => v);
  const r3 = createDiv().parent(secL).class('row2');
  labeled(r3, 'Color luz', ui.lightCol = createColorPicker('#fff6e8'));
  labeled(r3, 'Color ambiente', ui.ambCol = createColorPicker('#b8c4ff'));
  ui.lightAng = slider(secL, 'Ángulo de la luz', 0, 360, degrees(lightAngle), 1, v => Math.round(v) + '°');
  ui.lightH = slider(secL, 'Altura de la luz', -300, 600, 140, 1, v => v);
  const cr2 = createDiv().parent(secL).class('check-grid');
  ui.lightMove = createCheckbox('Luz girando', false).parent(cr2);
  ui.showLight = createCheckbox('Ver la luz', true).parent(cr2);

  // ---------- Vista ----------
  const secV = section(panel, 'Vista');
  const cr3 = createDiv().parent(secV).class('check-grid');
  ui.autoRotate = createCheckbox('Auto-rotar', false).parent(cr3);
  ui.showHUD = createCheckbox('Textura 2D', true).parent(cr3);
  ui.showHUD.changed(() => { document.getElementById('hud-label').style.display = ui.showHUD.checked() ? '' : 'none'; });
  const vg = createDiv().parent(secV).class('btn-grid');
  createButton('Guardar textura').parent(vg).mousePressed(exportTexture);
  createButton('Captura').parent(vg).mousePressed(() => saveCanvas('mario_turing', 'png'));
  createButton('Centrar cámara').parent(vg).mousePressed(resetView);
}

function resetView() {
  cam3d.camera(0, 0, 1.25 * (height / 2) / tan(PI / 6), 0, 0, 0, 0, 1, 0);
  modelAngle = 0;
}

function applyPattern(p) {
  ui.feed.value(p.feed); ui.feed.refresh();
  ui.kill.value(p.kill); ui.kill.refresh();
  ui.da.value(1.0); ui.da.refresh();
  ui.db.value(0.5); ui.db.refresh();
  ui.seedSel.selected(String(p.seed));
  reseed();
}

function togglePause() {
  paused = !paused;
  ui.pauseBtn.html(paused ? '▶ Continuar' : '❚❚ Pausar');
}

// --- helpers de UI ----------------------------------------------------
function section(parent, title) {
  const s = createDiv().parent(parent).class('section');
  createElement('h2', title).parent(s);
  return s;
}

function slider(parent, label, min, max, val, step, fmt) {
  const row = createDiv().parent(parent).class('slider-row');
  const top = createDiv().parent(row).class('slider-top');
  createSpan(label).parent(top);
  const out = createSpan('').parent(top).class('val');
  const s = createSlider(min, max, val, step).parent(row);
  s.refresh = () => out.html(fmt(+s.value()));
  s.input(s.refresh);
  s.refresh();
  return s;
}

function labeled(parent, label, el) {
  const w = createDiv().parent(parent).class('field');
  createSpan(label).parent(w).class('sublabel');
  el.parent(w);
  return el;
}

function hexToVec(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

// =====================================================================
function canvasSize() {
  const wrap = document.getElementById('canvas-wrap');
  return { w: Math.max(200, wrap.clientWidth), h: Math.max(200, wrap.clientHeight) };
}

function windowResized() {
  if (!cam3d) return;            // aún cargando (preload)
  const { w, h } = canvasSize();
  resizeCanvas(w, h);
  const z = (height / 2) / tan(PI / 6);
  setCamera(hudCam);
  hudCam.perspective();
  hudCam.camera(0, 0, z, 0, 0, 0, 0, 1, 0);
  setCamera(cam3d);
  cam3d.perspective();
}
