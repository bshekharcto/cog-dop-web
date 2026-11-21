import { Injectable } from '@angular/core';
import { BehaviorSubject, map } from 'rxjs';
import { AlertSeverity } from './dop.models';

/** Which alerts pop up: only the critical ones (default), all of them, or none. */
export type PopupMode = 'critical' | 'all' | 'off';

const KEY = 'dop.alertPopupMode';
const OLD_KEY = 'dop.alertPopups'; // the old on/off switch: '0' meant off

/**
 * Which pop-up alert notifications (the cards that slide in when a new alert arrives) are shown.
 * Industry practice for a control room (ISA-18.2 / EEMUA 191): only what needs a person right now
 * interrupts them. So the default is "Critical only"; warnings go to the Alerts list and the bell
 * count. The choice is remembered per browser. Hiding pop-ups never hides alerts: they stay in the
 * Alerts screen and in the open-alerts count.
 */
@Injectable({ providedIn: 'root' })
export class DopAlertPopups {
  private readonly state = new BehaviorSubject<PopupMode>(this.load());
  readonly mode$ = this.state.asObservable();
  /** True while any pop-ups are shown (kept for the older code that used the on/off switch). */
  readonly enabled$ = this.state.pipe(map(m => m !== 'off'));

  get mode(): PopupMode {
    return this.state.value;
  }

  get enabled(): boolean {
    return this.state.value !== 'off';
  }

  /** Does an alert of this severity get a pop-up now? */
  allows(severity: AlertSeverity): boolean {
    const m = this.state.value;
    return m === 'all' || (m === 'critical' && severity === 'critical');
  }

  set(mode: PopupMode): void {
    this.state.next(mode);
    try {
      localStorage.setItem(KEY, mode);
    } catch {
      /* private mode: just not remembered */
    }
  }

  private load(): PopupMode {
    try {
      const v = localStorage.getItem(KEY);
      if (v === 'critical' || v === 'all' || v === 'off') return v;
      if (localStorage.getItem(OLD_KEY) === '0') return 'off';
    } catch {
      /* use the default */
    }
    return 'critical';
  }
}
