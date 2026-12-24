// Dusk Stack renderer: one WebGL2 scene driven only by simState. Public surface: createRenderer().
// World frame: x right, y up, z = -s (wrapped every 600 m); the curve and rise of the road exist only in
// the vertex shaders (shaderlib.js), so everything here places things on a straight road.
import * as THREE from '../../vendor/three.module.min.js';
import { G, WORLD, mkMat, updateGlobals, setAtmosphere, bendPoint } from './shaderlib.js';
import { RNG, Geo, makeCanvas, canvasTex, packRGB, makeNoise, texBudget } from './util.js';
import { createSky } from './sky.js';
import { createRoad, Mirror, MIRROR_LAYER } from './road.js';
import { createRoadside, propMaterial } from './roadside.js';
import { buildVehicleAtlas, SPECS } from './vehicleArt.js';
import { Vehicles, createVehicleMaterial } from './vehicles.js';
import { GlowBatch, ShadowBatch, Post } from './effects.js';

// Quality tiers (contract 4.5). nearDist = rear of a vehicle within this many metres ahead of the bike gets
// the close-up mesh; hiDist / mirrorDist / bodyDist are metres ahead of the bike.
export const TIERS = {
  high:   { dpr: 2.0, scale: 1.0,  samples: 4, mirrorDist: 130, mirrorBuildings: true,  farCount: 12, nearDist: 12, hiDist: 58, bodyDist: 270, glowDist: 260, poolDist: 160, shadowDist: 220, glowLimit: 640, dressing: true,  chroma: true,  grain: true,  shafts: true,  lens: true, people: 300, mirrorRes: [0.42, 0.30], taps: 7 },
  medium: { dpr: 1.5, scale: 1.0,  samples: 2, mirrorDist: 60,  mirrorBuildings: true,  farCount: 6,  nearDist: 9,  hiDist: 40, bodyDist: 270, glowDist: 260, poolDist: 120, shadowDist: 200, glowLimit: 480, dressing: true,  chroma: false, grain: true,  shafts: true,  lens: true, people: 220, mirrorRes: [0.42, 0.30], taps: 5 },
  low:    { dpr: 1.1, scale: 1.0,  samples: 0, mirrorDist: 0,   mirrorBuildings: false, farCount: 0,  nearDist: 0,  hiDist: 25, bodyDist: 200, glowDist: 215, poolDist: 70,  shadowDist: 140, glowLimit: 300, dressing: false, chroma: false, grain: false, shafts: false, lens: false, people: 150, mirrorRes: [0.40, 0.28], taps: 3 },
};
const TIER_ORDER = ['high', 'medium', 'low'];
export const PROP_FAMILIES = ['stack', 'finish', 'hazards', 'busstop', 'gates', 'taxidoor', 'weather'];

const RAD = Math.PI / 180;
const CAM = { back: 6.0, up: 3.4, pitch: 14.7 * RAD, tallFrom: 3, upPerCrate: 0.22, pitchPerCrate: 0.8 * RAD, lag: 0.15, follow: 0.85, aimAhead: 20, fovMin: 62, hHalfTan: 0.338, fovSpeed: 6, topSpeed: 16.7 };

const CLEAR_BEFORE = 45, CLEAR_AFTER = 5;          // metres round the delivery door without trees, poles or hanging signs

function coarsePointer() {
  try { return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches; } catch (e) { return false; }
}

// createRenderer(canvas, { quality, consts, onContextLost, onContextRestored, onTier, props })
//   quality   'auto' | 'high' | 'medium' | 'low'
//   consts    the sim's CONSTS (required)
//   onContextLost() / onContextRestored()   the shell shows / hides its message
//   onTier(tier, renderScale)               called whenever the tier in use changes
//   props     optional { family: module } map to mount instead of loading ./props/<family>.js on demand
// Throws Error('webgl2') when WebGL2 is not available.
export function createRenderer(canvas, { quality = 'auto', consts, onContextLost = null, onContextRestored = null, onTier = null, props = null } = {}) {
  let gl = null;
  try { gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, alpha: false, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (!gl) throw new Error('webgl2');
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: false, depth: false, stencil: false, alpha: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(CAM.fovMin, 0.5, 0.25, 2500);
  const post = new Post(renderer, { samples: 4 });

  let lost = false, disposed = false;

  // ---- tier state
  let mode = TIER_ORDER.includes(quality) ? quality : 'auto';
  let tierName = mode === 'auto' ? (coarsePointer() ? 'medium' : 'high') : mode;
  let tier = TIERS[tierName];
  let scaleOverride = 0;                          // auto mode only: a render scale other than the tier's own
  // auto quality: the frame clock, the running 2 s window, the step on trial and what is remembered between runs
  const auto = { cool: 2.5, span: 0, sum: 0, sq: 0, frames: 0, last: 0, trial: null, hold: 0, good: 0, upNext: false, ups: true };

  // ---- world
  const noise = makeNoise(256);
  G.uNoise.value = noise.tex;
  const sky = createSky(noise.tex);
  scene.add(sky.mesh);
  const mirror = new Mirror(post.hdr);
  const road = createRoad(noise, mirror.target.texture);
  scene.add(road.mesh);
  const staticGlow = new GlowBatch(700, { wrap: true, dynamic: false });
  const glow = new GlowBatch(640, { wrap: false, dynamic: true });
  const shadows = new ShadowBatch(200), pools = new ShadowBatch(200, true);
  scene.add(staticGlow.mesh, staticGlow.mirror, glow.mesh, glow.mirror, shadows.mesh, pools.mesh);
  const roadside = createRoadside(scene, noise, staticGlow, road.uniforms);
  // sharper vehicle textures where the close-up meshes are used (decided once, by the starting tier)
  const art = buildVehicleAtlas({ detail: tierName === 'high' ? 1.5 : tierName === 'medium' ? 1.2 : 1 });
  const vehicles = new Vehicles(scene, art, glow, shadows, pools, consts);
  const vehicleMaterial = createVehicleMaterial(art, false);

  // everything drawn for the road reflection carries a render order between the sky and the road: it lives on its
  // own layer and is drawn only into the small mirror target (the sky is in both)
  function sortLayers() {
    scene.traverse((o) => { if (o.isMesh && o.renderOrder < 0 && o.renderOrder > -100) o.layers.set(MIRROR_LAYER); });
    sky.mesh.layers.enable(MIRROR_LAYER);
  }
  sortLayers();

  // ---- per-frame view handed to the prop families
  const view = {
    sBike: 0, xBike: 0, z0: 0, alpha: 0, time: 0, dt: 0, reducedMotion: false,
    bikeMatrix: vehicles.bikeMatrix, camera,
    zOf(s) { return view.z0 - (s - view.sBike); },
    visible(s, margin = 0) { return s >= view.sBike - 40 - margin && s <= view.sBike + 300 + margin; },
  };

  // ---- prop families
  const postFacade = { setLens(texture, amount, time) { if (tier.lens) post.setLens(texture, amount, time); else post.setLens(null, 0, 0); } };
  const makeCtx = () => ({
    THREE, scene, mkMat, G, WORLD, glow, shadows, pools, art,
    util: { RNG, Geo, makeCanvas, canvasTex, packRGB, texBudget },
    consts, SPECS, noise, propMaterial, vehicleMaterial, post: postFacade, tier: tierName,
  });
  const modules = {};                              // family name -> module (once loaded)
  const families = [];                             // { name, inst }
  let lastInfo = null, warned = {};
  const warn = (name, what, e) => { if (!warned[name + what]) { warned[name + what] = 1; console.warn(`[render] prop family "${name}" ${what} failed:`, e); } };
  function mountFamily(name) {
    const mod = modules[name];
    if (!mod || typeof mod.create !== 'function') return;
    try {
      const inst = mod.create(makeCtx());
      if (!inst || typeof inst.update !== 'function') return;
      families.push({ name, inst });
      if (lastInfo && typeof inst.reset === 'function') inst.reset(lastInfo);
    } catch (e) { warn(name, 'create', e); }
  }
  function unmountFamilies() {
    for (const f of families) { try { if (typeof f.inst.dispose === 'function') f.inst.dispose(); } catch (e) { warn(f.name, 'dispose', e); } }
    families.length = 0;
    post.setLens(null, 0, 0);
  }
  function remountFamilies() { unmountFamilies(); for (const name of PROP_FAMILIES) mountFamily(name); sortLayers(); warmUp(); }
  // compile every shader now (hidden meshes too), so that none is built in the middle of a ride. The programs belong to
  // the scene target: the same material compiled for the screen would be a different program.
  function warmUp() {
    if (lost || disposed) return;
    try {
      renderer.setRenderTarget(post.target); renderer.compile(scene, camera);
      renderer.setRenderTarget(null); renderer.compile(post.scene, post.cam);
    } catch (e) { renderer.setRenderTarget(null); warn('all', 'compile', e); }
  }
  // Families are optional at run time: a missing or broken module is skipped, the rest still mount.
  const ready = props
    ? Promise.resolve().then(() => { Object.assign(modules, props); if (!disposed) remountFamilies(); })
    : Promise.all(PROP_FAMILIES.map((name) => import(`./props/${name}.js`).then((m) => { modules[name] = m; }, () => {})))
      .then(() => { if (!disposed) remountFamilies(); });

  // ---- size and tiers
  const size = { w: 300, h: 600, dpr: 1, pr: 1 };
  function applySize() {
    const scale = scaleOverride || tier.scale;
    const pr = Math.max(Math.min(1, size.dpr), Math.min(size.dpr, tier.dpr) * scale);     // never fewer pixels than CSS pixels
    size.pr = pr;
    renderer.setPixelRatio(pr);
    renderer.setSize(size.w, size.h, true);
    post.setSize(Math.max(2, Math.floor(size.w * pr)), Math.max(2, Math.floor(size.h * pr)));
    mirror.setSize(post.w * tier.mirrorRes[0], post.h * tier.mirrorRes[1]);
    camera.aspect = size.w / size.h;
  }
  function applyTier(name, remount = true) {
    tierName = name; tier = TIERS[name];
    post.setQuality({ samples: tier.samples, chroma: tier.chroma, grain: tier.grain, shafts: tier.shafts });
    vehicles.setTier({ nearDist: tier.nearDist, hiDist: tier.hiDist, mirrorDist: tier.mirrorDist, bodyDist: tier.bodyDist, farCount: tier.farCount, glowDist: tier.glowDist, poolDist: tier.poolDist, shadowDist: tier.shadowDist });
    roadside.setDetail({ mirror: tier.mirrorBuildings, dressing: tier.dressing, people: tier.people });
    glow.setLimit(tier.glowLimit); road.setTaps(tier.taps);
    applySize();
    if (remount) remountFamilies();
    autoWait(4);
    tellTier();
  }
  function tellTier() { if (onTier) { try { onTier(tierName, scaleOverride || tier.scale); } catch (e) { /* shell's problem */ } } }
  applyTier(tierName, false);

  // ---- auto quality
  // Mean frame time over 2 s above 20 ms = too slow: take one step down and keep it only if it really bought at least 15%.
  // If it did not (a frame-rate cap such as a battery saver, or a phone limited by something other than pixels), the step
  // is undone and nothing more is tried until frames get a third slower still. A steady 33.3 ms looks exactly like a cap,
  // so there the trial is only a short dip in resolution. Steps back up happen between runs, at most one per run.
  const MARGIN = 0.85, SLOW = 0.020, FAST = 0.0175;
  const wallClock = () => (typeof performance !== 'undefined' ? performance.now() : 0) / 1000;
  function autoWait(t) { auto.cool = t; auto.span = auto.sum = auto.sq = auto.frames = 0; }
  function autoReset() { auto.trial = null; auto.hold = 0; auto.good = 0; auto.upNext = false; auto.ups = true; autoWait(2.5); }
  function setScale(v) { scaleOverride = v; applySize(); tellTier(); }
  const lastScale = () => Math.min(1, 1 / Math.min(size.dpr, TIERS.low.dpr));     // the last resort at low: one pixel per CSS pixel
  function stepDown(mean) {
    const i = TIER_ORDER.indexOf(tierName);
    if (i < TIER_ORDER.length - 1) { auto.trial = { tier: tierName, scale: scaleOverride, mean }; applyTier(TIER_ORDER[i + 1]); }
    else if (!scaleOverride && lastScale() < 0.97) { auto.trial = { tier: tierName, scale: 0, mean }; setScale(lastScale()); autoWait(1); }
    else auto.hold = mean;                                                          // nothing left to give up
    if (auto.upped) auto.ups = false;                                               // the step back up did not hold: do not try again
  }
  function autoQuality(dt) {
    const now = wallClock(), wall = now - auto.last; auto.last = now;
    if (mode !== 'auto' || !(dt > 0)) return;
    // the shell clamps dt to 1/30 s; below 30 fps only the wall clock still tells how slow it is (long gaps are pauses)
    if (dt > 0.0333 && wall > dt && wall < 0.25) dt = wall;
    if (auto.cool > 0) { auto.cool -= dt; return; }
    auto.span += dt; auto.sum += dt; auto.sq += dt * dt; auto.frames++;
    if (auto.span < (auto.trial && auto.trial.probe ? 1 : 2)) return;
    const mean = auto.sum / auto.frames, sd = Math.sqrt(Math.max(0, auto.sq / auto.frames - mean * mean));
    auto.span = auto.sum = auto.sq = auto.frames = 0;
    if (mean > FAST) auto.good = 0; else { auto.good += 2; if (auto.good >= 20) auto.upNext = true; }
    if (auto.trial) {
      const t = auto.trial, won = mean <= t.mean * MARGIN;
      auto.trial = null;
      if (t.probe) { setScale(t.scale); autoWait(0.5); if (won) stepDown(t.mean); else auto.hold = t.mean; return; }
      if (!won) { auto.hold = Math.max(t.mean, mean); scaleOverride = t.scale; if (t.tier !== tierName) applyTier(t.tier); else setScale(t.scale); return; }
    }
    if (mean <= SLOW || mean < auto.hold * 1.33) return;
    if (!scaleOverride && Math.abs(mean - 1 / 30) < 0.0012 && sd < 0.003 && size.pr > 1.05) {
      auto.trial = { probe: true, scale: 0, mean }; scaleOverride = 0.72; applySize(); autoWait(0.3);
    } else stepDown(mean);
  }
  // between runs: one step back towards the tier this device started with, once the current one has run freely for 20 s
  function autoStepUp() {
    auto.upped = false;
    if (mode !== 'auto' || !auto.upNext || !auto.ups || auto.trial) return;
    const base = TIER_ORDER.indexOf(coarsePointer() ? 'medium' : 'high'), i = TIER_ORDER.indexOf(tierName);
    auto.upNext = false; auto.good = 0;
    if (scaleOverride) { auto.upped = true; auto.hold = 0; setScale(0); autoWait(2.5); } else if (i > base) { auto.upped = true; auto.hold = 0; applyTier(TIER_ORDER[i - 1]); }
  }

  // ---- context loss
  const onLost = (e) => { e.preventDefault(); lost = true; if (onContextLost) { try { onContextLost(); } catch (err) { /* ignore */ } } };
  const onRestored = () => { lost = false; applySize(); warmUp(); autoWait(4); if (onContextRestored) { try { onContextRestored(); } catch (err) { /* ignore */ } } };
  canvas.addEventListener('webglcontextlost', onLost, false);
  canvas.addEventListener('webglcontextrestored', onRestored, false);

  // ---- camera
  let camX = 0, camSnap = true;
  const _p = new THREE.Vector3(), _t = new THREE.Vector3();
  function placeCamera(st, extras) {
    const bike = st.bike || {}, stack = st.stack || {}, fx = st.fx || {};
    const rm = !!extras.reducedMotion, dt = extras.dt || 0, z0 = view.z0;
    const want = CAM.follow * view.xBike;
    if (camSnap || !(dt > 0)) { camX = want; camSnap = false; } else camX += (want - camX) * (1 - Math.exp(-dt / CAM.lag));
    const tall = Math.max(0, (stack.total || 0) - CAM.tallFrom);   // from 4 crates up: higher and looking down a little more
    const camY = CAM.up + CAM.upPerCrate * tall;
    const shake = rm ? 0 : (fx.shake || 0), jolt = rm ? 0 : (fx.jolt || 0), dip = rm ? 0 : (fx.dip || 0);
    const pitch = CAM.pitch + CAM.pitchPerCrate * tall + 1.5 * RAD * (bike.brake || 0) + 1.0 * RAD * dip;
    _p.set(camX + 0.05 * shake * Math.sin(extras.time * 188.5 + 1.3), camY - 0.06 * jolt, z0 + CAM.back);
    _t.set(camX * 0.9, _p.y - (CAM.back + CAM.aimAhead) * Math.tan(pitch), z0 - CAM.aimAhead);
    bendPoint(_p, z0); bendPoint(_t, z0);
    camera.position.copy(_p);
    if (rm) camera.up.set(0, 1, 0); else camera.up.set(Math.sin(0.35 * (stack.roll || 0)), 1, 0).normalize();
    const fov = Math.max(CAM.fovMin, 2 * Math.atan(CAM.hHalfTan / camera.aspect) / RAD) + CAM.fovSpeed * Math.min(1, (bike.v || 0) / CAM.topSpeed);
    if (Math.abs(fov - camera.fov) > 1e-4) camera.fov = fov;
    camera.updateProjectionMatrix();
    camera.lookAt(_t);
    camera.updateMatrixWorld();
    // where the horizon sits on screen (the road keeps its reflection samples below it)
    camera.getWorldDirection(_t); _t.y = 0; _t.normalize().multiplyScalar(1000).add(camera.position).project(camera);
    road.setView(post.w, post.h, _t.y * 0.5 + 0.5);
  }

  const EMPTY = {};
  let lastStats = { calls: 0, triangles: 0 };
  function render(st, alpha = 0, extras = EMPTY) {
    if (lost || disposed || !st || !st.bike) return;
    const time = extras.time || 0, dt = extras.dt || 0, DT = consts.DT || 1 / 120;
    const bike = st.bike;
    // 1 view (linear extrapolation by the leftover fraction of a fixed step)
    const sBike = bike.s + (bike.v || 0) * alpha * DT, xBike = bike.x + (bike.vx || 0) * alpha * DT;
    const z0 = -(((sBike % WORLD.L) + WORLD.L) % WORLD.L);
    view.sBike = sBike; view.xBike = xBike; view.z0 = z0; view.alpha = alpha; view.time = time; view.dt = dt; view.reducedMotion = !!extras.reducedMotion;
    // 2 globals: bend, time, weather and light
    const heading = updateGlobals(z0, time);
    const rain = st.rain || EMPTY, light = st.light || EMPTY;
    const dusk = light.t || 0;
    setAtmosphere({ dusk, wet: rain.wetness === undefined ? 0.35 : rain.wetness, rain: rain.intensity || 0, flash: rain.flash || 0, lamps: light.lamps === undefined ? 1 : light.lamps, fog: rain.fog || 0 });
    post.setExposure(1 + 0.10 * Math.min(1, dusk * 2) + 0.16 * Math.max(0, dusk * 2 - 1));
    post.setSunStrength(Math.max(0, 1 - dusk * 2.2));
    // the last stretch before the delivery door stays free of trees, poles and hanging signs
    if (lastInfo && lastInfo.doorS > 0) G.uClear.value.set(view.zOf(lastInfo.doorS - CLEAR_BEFORE), view.zOf(lastInfo.doorS + CLEAR_AFTER)); else G.uClear.value.set(-1e6, 1e6);
    // 3 world, camera, sky
    road.update(z0); roadside.update(z0);
    placeCamera(st, extras);
    sky.update(camera, heading);
    // 4-5 dynamic batches: vehicles, AI bikes, player
    glow.clear(); shadows.clear(); pools.clear();
    vehicles.write(st, view);
    // 6 prop families
    for (let i = 0; i < families.length; i++) {
      const f = families[i];
      try { f.inst.update(st, view); } catch (e) { warn(f.name, 'update', e); }
    }
    // 7-8 commit and draw (scene into the HDR target, then the one post pass)
    glow.commit(); shadows.commit(); pools.commit();
    renderer.info.reset();
    mirror.render(renderer, scene, camera);
    post.render(scene, camera);
    lastStats.calls = renderer.info.render.calls; lastStats.triangles = renderer.info.render.triangles;
    autoQuality(dt);
  }

  return {
    ready,                                          // resolves once the prop families that exist are mounted
    setSize(wCss, hCss, dpr = 1) {
      size.w = Math.max(1, Math.round(wCss)); size.h = Math.max(1, Math.round(hCss)); size.dpr = Math.max(0.5, Math.min(dpr || 1, 2));
      applySize();
    },
    // new run: per-run things only (the prop families redraw their name canvases and clear their pools)
    reset(orderInfo) {
      lastInfo = orderInfo || null;
      camSnap = true;
      autoStepUp();
      vehicles.reset();
      for (const f of families) { if (typeof f.inst.reset === 'function') { try { f.inst.reset(lastInfo); } catch (e) { warn(f.name, 'reset', e); } } }
    },
    render,
    setQuality(q) {
      mode = TIER_ORDER.includes(q) ? q : 'auto';
      scaleOverride = 0;
      const want = mode === 'auto' ? (coarsePointer() ? 'medium' : 'high') : mode;
      if (want !== tierName) applyTier(want); else applySize();
      autoReset();
    },
    info() {
      const m = renderer.info.memory, scale = scaleOverride || tier.scale;
      // colour + mips + depth of the scene target, plus the small mirror target
      const px = post.w * post.h, bpp = post.hdr ? 8 : 4;
      return {
        calls: lastStats.calls, triangles: lastStats.triangles, textures: m.textures, geometries: m.geometries,
        tier: tierName, quality: mode, dpr: Math.min(size.dpr, tier.dpr), renderScale: scale, hdr: post.hdr, lost,
        // extras for budget reports
        textureMB: +(texBudget.bytes / 1048576).toFixed(2),
        targetMB: +((px * bpp * (4 / 3) + px * bpp * post.samples + px * 4 * Math.max(1, post.samples) + mirror.target.width * mirror.target.height * (bpp * (4 / 3) + 4)) / 1048576).toFixed(2),
        pixels: [post.w, post.h], samples: post.samples, atlasDetail: art.detail,
        vehicles: Object.assign({}, vehicles.stats), glows: glow.n, families: families.map((f) => f.name),
      };
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      canvas.removeEventListener('webglcontextlost', onLost, false);
      canvas.removeEventListener('webglcontextrestored', onRestored, false);
      unmountFamilies();
      vehicles.dispose(); vehicleMaterial.dispose(); roadside.dispose(); road.dispose(); mirror.dispose(); sky.dispose();
      staticGlow.dispose(); glow.dispose(); shadows.dispose(); pools.dispose(); post.dispose();
      art.atlasTex.dispose(); art.maskTex.dispose(); noise.tex.dispose();
      renderer.dispose();
    },
    // for tests and the integrator (not part of the contract)
    debug: { THREE, renderer, scene, camera, view, vehicles, roadside, post, glow, staticGlow, art, G, CAM, families, texBudget },
  };
}
