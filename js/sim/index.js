// Dusk Stack sim: public surface (CONTRACT 2.1). Pure logic: runs under node and in the browser unchanged.
import { DT, KMH, BLINK_HZ, ROAD, VEHICLES, STACK, DOOR, FINISH } from './constants.js';

export { DT, KMH, BLINK_HZ, ROAD, VEHICLES, STACK, DOOR, FINISH };
export const CONSTS = { DT, BLINK_HZ, ROAD, VEHICLES, STACK, DOOR, FINISH };
export { TUNABLES } from './tunables.js';
export { ORDERS, PROFILES, orderInfo } from './orders.js';
export { payMultiplier, timeBonus, scoreRun, starsFor } from './scoring.js';
export { createBot, BOT_NAMES } from './bots.js';
export { createSim } from './sim.js';

// shared hard blink for indicators and hazards
export function blinkOn(clock) { return (clock * BLINK_HZ) % 1 < 0.5; }
