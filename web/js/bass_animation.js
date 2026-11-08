// Render measured energy only, with time-based dynamics independent of display Hz.
export class BassEnvelope {
  constructor() { this.level = 0; this.kick = 0; this.lastTime = null; }
  update(sample, now, muted = false) {
    const dt = this.lastTime === null ? 1 / 60 : Math.min(.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    if (muted) { this.level = 0; this.kick = 0; return { level: 0, kick: 0 }; }
    const fresh = sample.available && now - sample.updatedAt < 250 && now >= sample.updatedAt;
    const target = fresh ? Math.max(0, Math.min(1, sample.energy || 0)) : 0;
    const attackOrRelease = target > this.level ? .012 : .13;
    this.level += (target - this.level) * (1 - Math.exp(-dt / attackOrRelease));
    const onset = fresh ? Math.max(0, Math.min(1, sample.onset || 0)) : 0;
    this.kick += (onset - this.kick) * (1 - Math.exp(-dt / (onset > this.kick ? .01 : .09)));
    if (this.level < .0005) this.level = 0;
    if (this.kick < .0005) this.kick = 0;
    return { level: this.level, kick: this.kick };
  }
}
