// Internal scene resolution. UI and final output stay at the display resolution.
// Use sustained frame intervals instead of CPU submission time (WebGPU is async).
const profiles = {
  performance: [0.52, 0.66, 0.82],
  balanced: [0.58, 0.78, 1],
  high: [0.76, 0.92, 1],
  cinematic: [1, 1, 1]
};

export class SkierResolution {
  constructor() { this.reset(); }

  reset(quality = 'balanced', height = 1080) {
    const [min, initial, max] = profiles[quality] || profiles.balanced;
    this.min = Math.max(min, Math.min(1, 480 / Math.max(1, height)));
    this.max = Math.max(this.min, max);
    this.scale = Math.max(this.min, initial);
    this.fastWindows = 0;
    this.cooldown = 900;
    this.elapsed = this.frames = 0;
    return this.scale;
  }

  sample(ms) {
    // Discard loading stalls and background tab gaps.
    if (!(ms > 0 && ms < 200) || this.min === this.max) return this.scale;
    if (this.cooldown > 0) {
      this.cooldown -= ms;
      return this.scale;
    }
    this.elapsed += ms;
    this.frames++;
    if (this.elapsed < 750 || this.frames < 10) return this.scale;
    const mean = this.elapsed / this.frames;
    this.elapsed = this.frames = 0;
    this.fastWindows = mean < 18.5 ? this.fastWindows + 1 : 0;
    const previous = this.scale;
    if (mean > 23) {
      this.scale = Math.max(this.min, previous - (mean > 33 ? 0.12 : 0.06));
    } else if (this.fastWindows >= 3) {
      this.scale = Math.min(this.max, previous + 0.06);
    }
    if (this.scale !== previous) {
      this.fastWindows = 0;
      this.cooldown = 750;
    }
    return this.scale;
  }
}
