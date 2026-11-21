import { Injectable } from '@angular/core';

const KEY = 'dop.alertSound';

/**
 * Short beep for new critical alerts. Off by default and remembered per browser. Browsers only
 * allow sound after a click, so the sound is switched on with the speaker button.
 */
@Injectable({ providedIn: 'root' })
export class DopAlertSound {
  enabled = this.load();
  private ctx: AudioContext | null = null;

  toggle(): void {
    this.enabled = !this.enabled;
    this.save();
    if (this.enabled) {
      this.ensureContext();
      this.beep(); // let the user hear what it sounds like
    }
  }

  /** Called for a new critical alert. */
  play(): void {
    if (this.enabled) this.beep();
  }

  private ensureContext(): AudioContext | null {
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      this.ctx = Ctx ? new Ctx() : null;
    }
    if (this.ctx?.state === 'suspended') void this.ctx.resume();
    return this.ctx;
  }

  private beep(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const tone = (freq: number, at: number): void => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.26);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.3);
    };
    tone(880, 0);
    tone(660, 0.3);
  }

  private load(): boolean {
    try {
      return localStorage.getItem(KEY) === '1';
    } catch {
      return false;
    }
  }

  private save(): void {
    try {
      localStorage.setItem(KEY, this.enabled ? '1' : '0');
    } catch {
      /* private mode: just not remembered */
    }
  }
}
