// Dusk Stack sim: the player's bike against vehicles, AI bikes and taxi doors (SPEC 9).
// Close shave, scrape, soft bump, crash. The bike never passes through anything.
import { ROAD, DOOR, BIKE } from './constants.js';

const HB = BIKE.len / 2, HW = BIKE.wid / 2;
const RANGE = 16;

export function createCollide(sim, traffic) {
  const { state, T, emit, dbg } = sim;
  const bike = state.bike;
  const gentle = sim.info.orderId === T.gentleOrder && !sim.info.double;
  let bx0 = 0, bx1 = 0, bRear = 0, bFront = 0;
  let shover = null, shoveCause = '', crashed = false;
  let hit = false;
  const B = { s0: 0, s1: 0, x0: 0, x1: 0, v: 0, vx: 0 };
  const doorTrack = new Map();

  function newTrack() { return { ps: false, px: false, nearMin: 1e9, rel: 0, side: 0, touched: false, scd: 0, bcd: 0, inLine: -9 }; }
  function box() { bx0 = bike.x - HW; bx1 = bike.x + HW; bRear = bike.s - HB; bFront = bike.s + HB; }

  function crash(cause, id, stop = null) { crashed = true; sim.crash(cause, id, stop); }

  // rel: how fast the two slide along each other, vx: how fast the bike came across. Standing and edging against
  // a standing car is only a nudge; the kick grows with speed.
  function scrape(t, id, withWhat, side, rel, vx) {
    if (t.scd > 0 || (bike.v < T.touchSpeed && rel < T.touchSpeed)) return;
    const k = Math.min(1, (rel + vx) / T.scrapeFullSpeed);
    t.scd = 0.6;
    bike.v *= T.scrapeSpeedMul;
    bike.steerPenalty = T.scrapeSteerTime;
    state.stats.scrapes++; state.stats.clean = false;
    state.fx.shake = k;
    sim.stack.kick(side * T.kickScrapeRollDeg * k, 0, 'scrape');     // stack top swings away from the contact
    emit('scrape', { id, with: withWhat, side });
  }

  // Why a rear-end crash happened, from what the player could see on the vehicle that was hit.
  function rearText(m, t, kind) {
    if (m.hazard) return 'Hazards on: it is standing still.';
    if (m.brake > 0.5) return 'Brake lights mean the column is stopping.';
    if (state.clock - t.inLine < 0.6) return kind === 'bike' ? 'You cut in behind a slow rider. Look for a gap that moves.' : 'You cut in behind a slow car. Look for a gap that moves.';
    return kind === 'bike' ? 'The rider ahead was slower than you.' : 'The car ahead was slower than you.';
  }

  // one obstacle box against the bike. m = owner (for id and push-back), t = tracker, kind = 'vehicle' | 'bike' | 'door'
  function test(m, t, kind, pass) {
    if (t.scd > 0 && pass === 0) t.scd -= 1 / 120;
    if (t.bcd > 0 && pass === 0) t.bcd -= 1 / 120;
    const sOv = bFront > B.s0 && bRear < B.s1;
    const xOv = bx1 > B.x0 && bx0 < B.x1;
    if (xOv && !t.px) t.inLine = state.clock;
    if (sOv && xOv) {
      hit = true;
      let rear;
      if (t.px && !t.ps) rear = true;
      else if (t.ps && !t.px) rear = false;
      else {
        const penS = Math.min(bFront - B.s0, B.s1 - bRear), penX = Math.min(bx1 - B.x0, B.x1 - bx0);
        rear = penS < penX;
      }
      if (pass > 0) rear = t.ps ? false : rear;
      if (rear) {
        if (bike.s < (B.s0 + B.s1) / 2) {
          const closing = bike.v - B.v;
          const hard = closing >= T.softBumpMaxClosing;
          if (hard && !gentle) { crash(kind === 'door' ? 'door' : 'rearEnd', m.id, { m, ds: B.s0 - m.s - HB - 0.15, v: B.v, text: kind === 'door' ? null : rearText(m, t, kind) }); return; }
          bike.s = B.s0 - HB - 0.1;
          if (bike.v > B.v) bike.v = B.v;
          t.touched = true;
          // rolling up to a bumper at walking pace is not a bump
          if (t.bcd <= 0 && closing >= T.touchClosing) {
            t.bcd = 0.6;
            state.stats.bumps++; state.stats.clean = false;
            const k = Math.min(1, closing / T.bumpFullSpeed);
            state.fx.dip = k;
            sim.stack.kick(0, hard ? T.kickHardHitPitchDeg : T.kickBumpPitchDeg * k, 'bump');
            if (hard) state.fx.shake = 1;
            emit('softBump', { id: m.id, with: kind === 'door' ? 'door' : 'rear', hard });
          }
        } else if (kind !== 'door') {
          // something ran into the bike's tail: the AI must never do this, so it is pushed back
          m.s = bRear - m.len / 2 - 0.05;
          if (m.v > bike.v) m.v = bike.v;
          dbg.aiRearEnds++;
        }
        box();
      } else {
        const side = (B.x0 + B.x1) / 2 > bike.x ? 1 : -1;
        const toward = side > 0 ? -B.vx : B.vx;
        const shove = toward > 0.05;
        const vxIn = Math.abs(bike.vx - B.vx);
        if (pass > 0 && !shove && !shover) {
          // wedged between two things: settle in the middle of what is left
          const mid = side > 0 ? (B.x0 + (bx0 + T.scrapePush)) / 2 : (B.x1 + (bx1 - T.scrapePush)) / 2;
          bike.x = mid; bike.vx = 0; bike.targetX = mid;
        } else {
          bike.x = side > 0 ? B.x0 - HW - T.scrapePush : B.x1 + HW + T.scrapePush;
          bike.vx = shove ? B.vx : 0;
          if (!shove) bike.targetX = bike.x;
        }
        t.touched = true;
        if (shove) {
          shover = m;
          shoveCause = kind === 'door' ? 'door' : kind === 'bike' ? 'bikeSwap' : (m.type === 'bus' ? 'bus' : 'blinker');
          dbg.shoves++;
          if (bike.v < 0.5) dbg.shovesStopped++;
        }
        scrape(t, m.id, kind, side, Math.abs(bike.v - B.v), vxIn);
        box();
      }
    }
    // close shave bookkeeping (uses the resolved position)
    const sNow = bFront > B.s0 && bRear < B.s1, xNow = bx1 > B.x0 && bx0 < B.x1;
    if (sNow && !xNow) {
      const clear = bx0 >= B.x1 ? bx0 - B.x1 : B.x0 - bx1;
      if (clear < t.nearMin) { t.nearMin = clear; t.side = bx0 >= B.x1 ? -1 : 1; t.rel = Math.abs(bike.v - B.v); }
    } else if (!sNow && t.ps && pass === 0) {
      if (t.nearMin < T.closeShaveClear && t.rel >= T.closeShaveRel && !t.touched && kind !== 'door') {
        state.stats.closeShaves++;
        emit('closeShave', { id: m.id, side: t.side });
      }
      t.nearMin = 1e9; t.touched = false;
    }
    t.ps = sNow; t.px = xNow;
  }

  function sweep(pass) {
    const all = traffic.all;
    for (let i = 0; i < all.length && !crashed; i++) {
      const m = all[i];
      const d = m.s - bike.s;
      if (d > RANGE || d < -RANGE) { if (pass === 0) { const q = m._; q.ps = false; q.px = false; q.nearMin = 1e9; } continue; }
      const q = m._;
      B.s0 = m.s - m.len / 2; B.s1 = m.s + m.len / 2; B.x0 = q.x0; B.x1 = q.x1; B.v = m.v; B.vx = m.vx;
      // q.x0/x1 are from the start of the traffic step: refresh
      B.x0 = m.x - m.wid / 2; B.x1 = m.x + m.wid / 2;
      test(m, q, q.moto ? 'bike' : 'vehicle', pass);
      if (!q.moto && m.doorOpen > 0.02 && !crashed) {
        let t = doorTrack.get(m.id);
        if (!t) { t = newTrack(); doorTrack.set(m.id, t); }
        B.s0 = m.s + DOOR.hingeDs - DOOR.len; B.s1 = m.s + DOOR.hingeDs;
        B.x0 = m.x + m.wid / 2; B.x1 = B.x0 + DOOR.reach * m.doorOpen; B.v = 0; B.vx = q.doorV;
        test(m, t, 'door', pass);
      }
    }
  }

  function step() {
    crashed = false; shover = null; hit = false;
    box();
    sweep(0);
    if (crashed) return;
    // walls
    let walled = false;
    if (bike.x < ROAD.xMin) { bike.x = ROAD.xMin; walled = true; } else if (bike.x > ROAD.xMax) { bike.x = ROAD.xMax; walled = true; }
    if (walled) { if (bike.targetX < ROAD.xMin) bike.targetX = ROAD.xMin; if (bike.targetX > ROAD.xMax) bike.targetX = ROAD.xMax; box(); }
    if (!hit) return;
    // second look: after being pushed, is the bike inside something else?
    hit = false;
    const before = bike.x;
    sweep(1);
    if (crashed) return;
    if (shover && (hit || walled)) {
      // shoved by a sideways-moving vehicle into another vehicle or the kerb
      const sq = shover._;
      const s0 = shover.s - shover.len / 2, s1 = shover.s + shover.len / 2;
      const stillIn = bFront > s0 && bRear < s1 && bx1 > shover.x - shover.wid / 2 - 0.02 && bx0 < shover.x + shover.wid / 2 + (shover.doorOpen > 0 ? DOOR.reach * shover.doorOpen : 0) + 0.02;
      if (stillIn || hit) { crash(shoveCause, shover.id); return; }
      void sq;
    }
    if (bike.x < ROAD.xMin) bike.x = ROAD.xMin; else if (bike.x > ROAD.xMax) bike.x = ROAD.xMax;
    void before;
  }

  return { step };
}
