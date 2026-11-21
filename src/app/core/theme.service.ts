import { computed, effect, Injectable, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark';
const KEY = 'dop.theme';

function initial(): ThemeMode {
  try {
    const saved = localStorage.getItem(KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    /* storage blocked: follow the system */
  }
  return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/**
 * Light or dark. The choice is kept per browser; the first time it follows the system setting.
 * Colours come from CSS tokens (styles.scss), so a screen changes by itself. Charts, tables and
 * the map read `isDark` because they draw with their own engines.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly mode = signal<ThemeMode>(initial());
  readonly isDark = computed(() => this.mode() === 'dark');

  constructor() {
    effect(() => {
      const m = this.mode();
      document.documentElement.dataset['theme'] = m;
      try {
        localStorage.setItem(KEY, m);
      } catch {
        /* the choice lasts until the page is reloaded */
      }
    });
  }

  toggle(): void {
    this.mode.update(m => (m === 'dark' ? 'light' : 'dark'));
  }
}
