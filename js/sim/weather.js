// Dusk Stack sim: the rain timeline and the light progression (SPEC 10, 11; CONTRACT 2.4).
import { DT } from './constants.js';
import { payMultiplier } from './scoring.js';

const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function createWeather(sim) {
  const { state, emit } = sim;
  const rng = sim.rngMisc;
  const rain = state.rain, light = state.light;
  const Tr = rain.T;
  let nextThunder = Tr + rng.range(4, 9);
  let didFar = false, didNear = false, didStart = false;
  let flashPeak = 0, flashT = 1;

  function thunder(strength, distant) {
    flashPeak = distant ? 0.3 : strength; flashT = 0;
    emit('thunder', { strength, distant });
  }
  function fields() {
    const c = state.clock, rem = Tr - c;
    const stage = rem > 30 ? 'clear' : rem > 12 ? 'wind' : rem > 5 ? 'warn' : rem > 0 ? 'drizzle' : 'rain';
    const k = clamp01((c - Tr) / 3);                     // 0..1 over the first 3 s of rain
    rain.remaining = rem;
    rain.wet = c >= Tr;
    rain.grip = k;
    rain.intensity = rem > 5 ? 0 : rem > 0 ? 0.15 : 0.15 + 0.85 * k;
    rain.wetness = rem > 5 ? 0.35 : rem > 0 ? 0.35 + 0.10 * (5 - rem) / 5 : 0.45 + 0.55 * k;
    rain.fog = rem > 30 ? 0 : rem > 5 ? 0.25 * (30 - rem) / 25 : rem > 0 ? 0.25 : 0.25 + 0.75 * k;
    rain.wind = rem > 30 ? 0 : rem > 0 ? 0.5 : 1;
    rain.multiplier = payMultiplier(c, Tr);
    light.t = clamp01(c / Tr);
    return stage;
  }
  function step() {
    const stage = fields();
    if (stage !== rain.stage) {
      rain.stage = stage;
      if (stage === 'wind' || stage === 'warn' || stage === 'drizzle') emit('rainStage', { stage });
    }
    const rem = rain.remaining;
    if (!didFar && rem <= 30) { didFar = true; thunder(0.4, true); }
    if (!didNear && rem <= 12) { didNear = true; thunder(0.85, false); }
    if (!didStart && rem <= 0) { didStart = true; emit('rainStart', {}); }
    if (rain.wet && state.clock >= nextThunder) { nextThunder = state.clock + rng.range(12, 25); thunder(rng.range(0.6, 1), false); }
    if (flashT < 0.25) {
      flashT += DT;
      // sharp attack, a second flicker, gone within 0.25 s
      const u = flashT / 0.25;
      rain.flash = u >= 1 ? 0 : flashPeak * (1 - u) * (u > 0.3 && u < 0.45 ? 0.35 : 1);
    } else rain.flash = 0;
    if (!light.lampsOn && (state.clock >= 0.35 * Tr || sim.gatePassed(1))) { light.lampsOn = true; emit('lampsOn', {}); }
    if (light.lampsOn && light.lamps < 1) light.lamps = Math.min(1, light.lamps + DT / 1.5);
  }
  rain.stage = fields();
  return { step };
}
