// Dusk Stack sim: tunables (CONTRACT 2.9). createSim({ tunables }) shallow-overrides any of them.
export const TUNABLES = Object.freeze({
  // steering and bike
  steerSpan: 11.7,            // m per viewport width (read by input.js)
  springFreq: 6.5,            // rad/s
  latAccelDry: 7.0, latAccelWet: 5.5,
  latSpeedBase: 0.6, latSpeedPerV: 0.3, latSpeedMax: 3.5,
  topSpeed: 16.7,
  accel: 4.0, accelFalloff: 0.8,
  coastDecel: 1.2,
  brakeDry: 7.0, brakeWet: 5.0,
  inputSlew: 6.0,
  startSpeed: 5.56,
  leanVisDegPerMs2: 2.5, leanVisMaxDeg: 25,
  // stack
  stackFreqHz: 1.0,
  stackDampBase: 0.35, stackDampPerCrate: 0.02, stackDampMin: 0.18,
  rollGainDeg: 1.7, pitchGainDeg: 1.48,
  gainPerCrate: 0.12, pitchGainPerCrate: 0.03,   // per crate above 4: roll, pitch
  shortPileEase: 0.05,        // below 4 crates: 1 - this x (missing crates)^2
  accelPitchWeight: 0.5,
  creakDeg: 8.5, dropDeg: 14,
  dropCooldown: 0.6, dropKeep: 0.5,
  kickPotholeRollDeg: 9, kickPotholePitchDeg: 6,   // at kickRefSpeed: safe at 20 km/h, drops a crate at about 40
  kickRefSpeed: 8.33, kickCap: 1.5,
  kickScrapeRollDeg: 6, kickBumpPitchDeg: 7,
  // contacts
  scrapeSpeedMul: 0.7, scrapePush: 0.05, scrapeSteerTime: 0.5,
  softBumpMaxClosing: 5.7,    // m/s closing (20 km/h): a thumb resting on the glass rides at 5.56 and must not crash
  gentleOrder: 1,             // on this order (not its Double) a hard hit costs a crate instead of ending the ride
  kickHardHitPitchDeg: 15,    // more than dropDeg: always throws the top crate
  touchSpeed: 1.5,            // m/s: slower than this a side touch only pushes the bike out
  touchClosing: 1.0,          // m/s: rolling up against a bumper slower than this is no bump
  scrapeFullSpeed: 4.0, bumpFullSpeed: 3.0,   // m/s at which the kick reaches its full size
  closeShaveClear: 0.30, closeShaveRel: 3.0,
  // route and clock
  eventSpacingMul: 1.0,
  rainTimeScale: 1.0,
  // traffic
  windowAhead: 240, windowBehind: 30,
  maxVehicles: 72, maxAiBikes: 6,
  aiAccel: 1.5, aiBrake: 4.0,
  gapBase: 2.0, gapTime: 0.8,
  wavePeriod: 11, waveLength: 120,
  // fairness
  tellMinTime: 1.2, tellMinDist: 25, tellTimeGap: 2.6, rainTellMul: 1.3,
  // nobody waits for ever: standing still this long after the rain started ends the order
  cancelAfterRain: 90, cancelStall: 30, cancelStallDist: 30, cancelWarn: 15,
  // finish
  overshootPenalty: 4.0, overshootStop: 15,
  stopSpeed: 0.5,
});
