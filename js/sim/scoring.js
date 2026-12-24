// Dusk Stack sim: pay, time bonus, stars (CONTRACT 2.8).
export function payMultiplier(time, T) {
  return time <= T ? 1.5 : Math.max(0.5, 1.0 - 0.5 * (time - T) / 30);
}
export function timeBonus(time, T) {
  return 10 * Math.max(0, Math.floor(T - time));
}
export function scoreRun({ delivered, total, time, T, clean, inBay }) {
  if (!delivered) return { multiplier: 0, crates: 0, time: 0, clean: 0, bay: 0, total: 0 };
  const multiplier = payMultiplier(time, T);
  const crates = Math.round(delivered * 100 * multiplier);
  const tb = timeBonus(time, T);
  const cl = clean ? 200 : 0;
  const bay = inBay ? 100 : 0;
  return { multiplier, crates, time: tb, clean: cl, bay, total: crates + tb + cl + bay };
}
export function starsFor({ delivered, total, dry }) {
  if (!delivered) return 0;
  if (dry && delivered === total) return 3;
  if (dry && delivered >= Math.ceil(total / 2)) return 2;
  return 1;
}
