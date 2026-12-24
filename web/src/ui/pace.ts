// Keeps playback smooth: how finely the light effects (glow, snow, rain...) are worked out while the preview moves. The video, the
// text and the canvas itself ALWAYS keep the screen's sharpness (user: playback never gets blurry); a device that is still too slow
// at the last level shows fewer pictures. Full quality again when it stands still; export never comes here.
export interface Level { /** Light effects at this part of the picture's size. */ detail: number; /** Finer than the screen. */ fine: boolean }
export const LEVELS: readonly Level[] = [{ detail: 1, fine: true }, ...[1, 0.6, 0.45, 0.36, 0.3, 0.25, 0.2].map(detail => ({ detail, fine: false }))];
const LAST = LEVELS.length - 1, STORE = 'ayah.pace.3', GOOD = 42; // ms between pictures
export class Pace {
  static readonly last = LAST;
  level: number;
  private key = '';
  private readonly known: Record<string, number>;
  /** Levels up to this one were too slow for these effects since the app was opened. */
  private readonly bad = new Map<string, number>();
  private gaps: number[] = [];
  private skip = 0;
  private calm = 0;
  private readonly phone: boolean;
  constructor(phone = matchMedia('(pointer: coarse)').matches) {
    this.phone = phone;
    try { this.known = JSON.parse(localStorage.getItem(STORE) ?? '{}') as Record<string, number>; } catch { this.known = {}; }
    this.level = this.first('');
  }
  /** Never seen before: a phone begins low when much is on, so it does not have to stutter first. */
  private first(key: string): number { const n = key ? key.split(',').length : 0; return key ? this.known[key] ?? (this.phone ? (n > 8 ? 6 : n > 5 ? 5 : 3) : n > 8 ? 2 : 0) : this.phone ? 1 : 0; }
  /** The effects that are on, as a word; '' = none. */
  use(key: string): void {
    if (key === this.key) return;
    this.key = key;
    this.level = Math.max(Math.min(LAST, (this.bad.get(key) ?? -1) + 1), this.first(key));
    this.settle();
  }
  start(): void { this.settle(); }
  private settle(): void { this.gaps = []; this.skip = 3; this.calm = 0; }
  /** One picture was drawn, `gap` ms after the one before. True when the level changed. */
  drew(gap: number): boolean {
    if (this.skip > 0) { this.skip--; return false; } // new programs and new sizes take a moment
    this.gaps.push(gap);
    if (this.gaps.length < 4) return false;
    const mid = [...this.gaps].sort((a, b) => a - b)[1]!;
    this.gaps.shift();
    if (mid <= GOOD) { // running well for 1.5 s: one finer, unless that was too slow before. So it ends at the best this device can do.
      if (++this.calm < 45) return false;
      const finer = this.level - 1 > (this.bad.get(this.key) ?? -1) && this.level > (this.phone ? 1 : 0);
      if (finer) this.level--;
      this.keep();
      this.settle();
      if (!finer) this.calm = -1e6; // settled
      return finer;
    }
    if (this.level >= LAST) return false;
    this.bad.set(this.key, Math.max(this.bad.get(this.key) ?? -1, this.level));
    this.level = Math.min(LAST, this.level + (mid > 150 ? 3 : mid > 90 ? 2 : 1));
    this.keep();
    this.settle();
    return true;
  }
  private keep(): void {
    if (!this.key) return;
    this.known[this.key] = this.level;
    const all = Object.keys(this.known);
    if (all.length > 60) delete this.known[all[0]!];
    try { localStorage.setItem(STORE, JSON.stringify(this.known)); } catch { /* private window */ }
  }
}
