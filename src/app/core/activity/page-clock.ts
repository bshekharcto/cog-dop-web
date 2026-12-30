/** Seconds and visits to send for one page. */
export interface PageDelta {
  page: string;
  seconds: number;
  visits: number;
}

/**
 * Times the page the person is looking at. Time counts ONLY while the browser tab is visible (browsers also report a
 * window that is completely covered or minimised as hidden) and the person is not idle (no mouse, key or touch for a
 * while). Window focus is deliberately NOT used: a page on a second monitor, or with the browser's inspector or address
 * bar focused, is still being looked at. One step
 * (the gap between two ticks) never adds more than {@link maxStepMs}, so a laptop that slept does not add hours.
 * {@link drain} hands over whole seconds per page (the leftover milliseconds carry over to the next one) and the
 * new visits; {@link restore} puts them back when sending failed.
 * Pure logic with an injectable clock, so it is unit tested without a browser.
 */
export class PageClock {
  private page: string | null = null;
  private visible = true;
  private idle = false;
  private last: number | null;
  private readonly ms = new Map<string, number>();
  private readonly visits = new Map<string, number>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxStepMs = 90_000
  ) {
    this.last = this.now();
  }

  get current(): string | null {
    return this.page;
  }

  /** Add the time since the last tick to the open page (only while visible). Call before anything that changes state. */
  tick(): void {
    const t = this.now();
    if (this.active && this.page !== null && this.last !== null) {
      const step = Math.min(Math.max(0, t - this.last), this.maxStepMs);
      if (step > 0) this.ms.set(this.page, (this.ms.get(this.page) ?? 0) + step);
    }
    this.last = this.active ? t : null;
  }

  private get active(): boolean {
    return this.visible && !this.idle;
  }

  /** The person moved to another page (or opened the first one). Staying on the same page is not a new visit. */
  setPage(page: string): void {
    this.tick();
    if (page === this.page) return;
    this.page = page;
    this.visits.set(page, (this.visits.get(page) ?? 0) + 1);
  }

  setVisible(visible: boolean): void {
    this.set(() => (this.visible = visible));
  }

  /** No mouse, key or touch for the idle limit: stop counting until the person does something. */
  setIdle(idle: boolean): void {
    this.set(() => (this.idle = idle));
  }

  get isIdle(): boolean {
    return this.idle;
  }

  private set(change: () => void): void {
    this.tick();
    change();
    this.last = this.active ? this.now() : null;
  }

  /** Whole seconds per page and new visits since the last drain. Empty when there is nothing to report. */
  drain(): PageDelta[] {
    this.tick();
    const out: PageDelta[] = [];
    const pages = new Set([...this.ms.keys(), ...this.visits.keys()]);
    for (const page of pages) {
      const whole = Math.floor((this.ms.get(page) ?? 0) / 1000);
      const visits = this.visits.get(page) ?? 0;
      if (whole > 0) this.ms.set(page, (this.ms.get(page) ?? 0) - whole * 1000);
      this.visits.delete(page);
      if (whole > 0 || visits > 0) out.push({ page, seconds: whole, visits });
    }
    return out;
  }

  /** Put drained values back (the report failed); they are added to whatever has been counted since. */
  restore(entries: PageDelta[]): void {
    for (const e of entries) {
      this.ms.set(e.page, (this.ms.get(e.page) ?? 0) + e.seconds * 1000);
      this.visits.set(e.page, (this.visits.get(e.page) ?? 0) + e.visits);
    }
  }
}
