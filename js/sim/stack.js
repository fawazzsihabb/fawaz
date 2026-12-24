// Dusk Stack sim: the crate stack. Two damped driven oscillators (roll, pitch), drops, crate poses,
// falling crates (SPEC 6, CONTRACT 2.4, 2.9). Angles in the state are radians.
import { DT, STACK } from './constants.js';

const RAD = Math.PI / 180;
const G = 9.81;

export function createStack(sim) {
  const { state, T, emit } = sim;
  const total = sim.info.crates;
  const st = state.stack;
  st.count = total; st.total = total;
  st.roll = 0; st.pitch = 0; st.lean = 0; st.creak = 0;
  st.crates = []; st.falling = [];
  for (let i = 0; i < total; i++) {
    // small fixed stagger so the pile does not look machine-made
    const h = Math.sin(i * 12.9898 + sim.info.orderId * 3.1) * 43758.5453;
    const f = h - Math.floor(h);
    st.crates.push({ id: i, dx: 0, dy: STACK.crateH * (i + 0.5), ds: 0, roll: 0, pitch: 0, yaw: (f - 0.5) * 0.09 });
  }
  const yaw0 = st.crates.map((c) => c.yaw);
  const fall = [];            // internal velocities for falling crates, parallel to st.falling

  // oscillator state in degrees
  let roll = 0, rollV = 0, pitch = 0, pitchV = 0;
  let cooldown = 0, creakT = 0;
  let kickCause = null, kickT = 0;
  let wob = 0;

  function params(n) {
    const m = Math.max(1, n);
    const w = 2 * Math.PI * T.stackFreqHz * Math.sqrt(4 / m);
    const z = Math.max(T.stackDampMin, T.stackDampBase - T.stackDampPerCrate * (m - 4));
    // A short pile swings a little less, so the last crate is hard to lose, but losing one or two never makes the rest safe.
    const over = m - 4, low = over < 0 ? 1 - T.shortPileEase * over * over : 0;
    const gr = low || 1 + T.gainPerCrate * over, gp = low || 1 + T.pitchGainPerCrate * over;
    return { w, z, kr: T.rollGainDeg * gr, kp: T.pitchGainDeg * gp };
  }
  let P = params(total), pFor = total;

  function kick(rollDeg, pitchDeg, cause) {
    roll += rollDeg; pitch += pitchDeg;
    kickCause = cause; kickT = 0.7;
  }

  function drop() {
    const bike = state.bike;
    const top = st.crates[st.count - 1];
    let cause;
    if (kickT > 0 && kickCause) cause = kickCause;
    else cause = Math.abs(roll) >= Math.abs(pitch) ? 'swerve' : 'brake';
    const number = st.count;
    // world pose of the leaving crate
    const cy = Math.cos(bike.yaw), sy = Math.sin(bike.yaw);
    const lds = -STACK.rackBack + top.ds, ldx = top.dx;
    const f = {
      id: top.id,
      s: bike.s + lds * cy - ldx * sy,
      x: bike.x + ldx * cy + lds * sy,
      y: STACK.rackY + top.dy,
      rx: -top.pitch, ry: -top.yaw, rz: top.roll, alpha: 1,
    };
    const side = roll >= 0 ? -1 : 1;                 // +roll: the top swings to -x
    const rl = Math.min(1, Math.abs(roll) / 10), pl = Math.max(-1, Math.min(1, pitch / 10));
    const h = Math.sin((top.id + 1) * 78.233 + number * 11.7) * 43758.5453;
    const r = h - Math.floor(h);
    fall.push({
      vs: bike.v * (0.45 + 0.25 * Math.max(0, pl)), vx: bike.vx * 0.5 + side * (0.6 + 1.4 * rl), vy: 1.1 + 0.6 * r,
      wx: -(2.5 + 3 * r) * (pl >= 0 ? 1 : -1), wy: (r - 0.5) * 4, wz: -side * (2 + 3 * rl), age: 0, rest: false,
    });
    st.falling.push(f);
    if (st.falling.length > 9) { st.falling.shift(); fall.shift(); }
    st.crates.pop();
    st.count--;
    state.stats.drops++;
    roll *= T.dropKeep; pitch *= T.dropKeep; rollV *= T.dropKeep; pitchV *= T.dropKeep;
    cooldown = T.dropCooldown;
    sim.lost.push({ number, cause, district: state.district.index, s: bike.s, t: state.clock });
    emit('drop', { crateId: top.id, number, cause, remaining: st.count, district: state.district.index });
    if (st.count === 0) sim.loadLost();
  }

  function pose() {
    const n = st.count;
    if (!n) return;
    const r = roll * RAD, p = pitch * RAD;
    let px = 0, py = 0, pz = 0;        // top-centre of the crate below, rack frame (dx, dy, ds)
    let prevR = 0, prevP = 0;
    const H = STACK.crateH, hw = STACK.crateW / 2, hd = STACK.crateD / 2;
    for (let i = 0; i < n; i++) {
      const c = st.crates[i];
      const k = Math.pow((i + 1) / n, 1.35);
      const cr = r * k, cp = p * k;
      // a tilted crate rests on its low edge: lift it so neighbours never interpenetrate
      const lift = hw * Math.abs(Math.sin(cr - prevR)) + hd * Math.abs(Math.sin(cp - prevP));
      const upx = -Math.sin(cr) * Math.cos(cp), upy = Math.cos(cr) * Math.cos(cp), upz = Math.sin(cp);
      // a little shear slide in the lean direction, growing up the pile
      const slide = 0.012 * k * i;
      const sx = -Math.sin(cr) * slide * 4, sz = Math.sin(cp) * slide * 4;
      c.dx = px + sx + upx * (H / 2);
      c.dy = py + lift + upy * (H / 2);
      c.ds = pz + sz + upz * (H / 2);
      c.roll = cr; c.pitch = cp;
      c.yaw = yaw0[c.id] + 0.25 * k * Math.sin(wob + c.id * 1.7) * Math.min(1, st.lean * 4);
      px = c.dx + upx * (H / 2); py = c.dy + upy * (H / 2); pz = c.ds + upz * (H / 2);
      prevR = cr; prevP = cp;
    }
  }

  function stepFalling() {
    for (let i = st.falling.length - 1; i >= 0; i--) {
      const f = st.falling[i], q = fall[i];
      q.age += DT;
      if (q.age >= 3) { st.falling.splice(i, 1); fall.splice(i, 1); continue; }
      f.alpha = q.age > 2.5 ? Math.max(0, (3 - q.age) / 0.5) : 1;
      if (q.rest) continue;
      q.vy -= G * DT;
      f.s += q.vs * DT; f.x += q.vx * DT; f.y += q.vy * DT;
      f.rx += q.wx * DT; f.ry += q.wy * DT; f.rz += q.wz * DT;
      const floor = STACK.crateH / 2 + 0.02;
      if (f.y <= floor) {
        f.y = floor;
        if (Math.abs(q.vy) > 0.8) { q.vy = -q.vy * 0.32; q.vs *= 0.6; q.vx *= 0.55; q.wx *= 0.5; q.wy *= 0.5; q.wz *= 0.5; }
        else {
          q.vy = 0;
          const dec = 6 * DT;
          const sp = Math.hypot(q.vs, q.vx);
          if (sp <= dec) {
            q.vs = 0; q.vx = 0; q.wx = 0; q.wy = 0; q.wz = 0; q.rest = true;
            // settle flat on the nearest face
            const hp = Math.PI / 2;
            f.rx = Math.round(f.rx / hp) * hp; f.rz = Math.round(f.rz / hp) * hp;
          } else { const k = (sp - dec) / sp; q.vs *= k; q.vx *= k; q.wx *= 0.985; q.wz *= 0.985; q.wy *= 0.97; }
        }
      }
    }
  }

  function step() {
    const bike = state.bike;
    const n = st.count;
    if (n !== pFor) { P = params(n); pFor = n; }
    if (n > 0) {
      const { w, z, kr, kp } = P;
      // past the bay the game brakes, not the player: that stop is hard but must not cost crates by itself
      const along = state.phase === 'overshoot' ? Math.max(bike.along, -5.5) : bike.along;
      const drive = along < 0 ? -along : -T.accelPitchWeight * along;
      const ra = w * w * (kr * bike.ax - roll) - 2 * z * w * rollV;
      rollV += ra * DT; roll += rollV * DT;
      const pa = w * w * (kp * drive - pitch) - 2 * z * w * pitchV;
      pitchV += pa * DT; pitch += pitchV * DT;
      if (cooldown > 0) cooldown -= DT;
      if (kickT > 0) kickT -= DT;
      const L = Math.hypot(roll, pitch);
      if (L >= T.dropDeg && cooldown <= 0) drop();
    }
    const L = st.count > 0 ? Math.hypot(roll, pitch) : 0;
    st.roll = roll * RAD; st.pitch = pitch * RAD; st.lean = L * RAD;
    st.creak = Math.max(0, Math.min(1, (L - T.creakDeg) / (T.dropDeg - T.creakDeg)));
    if (creakT > 0) creakT -= DT;
    if (L >= T.creakDeg && creakT <= 0 && st.count > 0) { creakT = 0.18; emit('creak', { level: st.creak }); }
    wob += DT * 9;
    pose();
    stepFalling();
  }

  pose();
  return { step, kick, leanDeg: () => Math.hypot(roll, pitch), rollDeg: () => roll, pitchDeg: () => pitch };
}
