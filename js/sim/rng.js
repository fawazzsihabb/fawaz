// Seeded RNG (mulberry32), same algorithm as the prototype's util.js RNG.
export class RNG {
  constructor(seed = 1) { this.s = seed >>> 0; }
  next() {
    let t = (this.s += 0x6D2B79F5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(a, b) { return Math.floor(this.range(a, b + 1)); }
  pick(arr) { return arr[Math.floor(this.next() * arr.length)]; }
  chance(p) { return this.next() < p; }
  uint() { return Math.floor(this.next() * 4294967296) >>> 0; }
  // weighted pick: pairs = [[value, weight], ...]
  weighted(pairs) {
    let tot = 0;
    for (let i = 0; i < pairs.length; i++) tot += pairs[i][1];
    let r = this.next() * tot;
    for (let i = 0; i < pairs.length; i++) { r -= pairs[i][1]; if (r < 0) return pairs[i][0]; }
    return pairs[pairs.length - 1][0];
  }
}
