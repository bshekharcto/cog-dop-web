import { Injectable, effect, inject, signal } from '@angular/core';
import { BehaviorSubject, distinctUntilChanged, map } from 'rxjs';
import { AuthService } from '../core/auth.service';

const KEY = 'dop.circle';

/**
 * Which postal circle the screens show ("all" = every circle the user may see). The control room
 * of a circle sees only its own vehicles; a directorate user can switch between circles.
 * Demo: the choice is kept in this browser and the sample feed filters by it. The real feed will
 * filter on the server by what the user is allowed to see. A "division" level is not here: the
 * routes carry a circle only, so divisions need the India Post organisation data.
 *
 * A user can be limited to some circles (demo Circle / Division / RMS accounts): the pickers then list
 * only those circles, "All circles" is not offered, and any other choice falls back to the first allowed one.
 */
@Injectable({ providedIn: 'root' })
export class DopScopeService {
  private readonly auth = inject(AuthService);
  private readonly all = signal<string[]>([]);

  /** Circles to choose from (the feed fills in every circle; a limited user sees only theirs). */
  get circles(): string[] {
    const allowed = this.auth.assignedCircles();
    const list = this.all();
    return allowed ? list.filter(c => allowed.includes(c)) : list;
  }
  set circles(v: string[]) {
    this.all.set(v);
    // a circle saved in this browser by another user or a demo session may not exist for this one: fall back to all
    const saved = this.subject.value;
    if (v.length > 0 && saved !== 'all' && !v.includes(saved)) this.subject.next('all');
  }

  /** True when the user may look at every circle ("All circles" can be offered). */
  get canSeeAll(): boolean {
    return this.auth.assignedCircles() === null;
  }

  private readonly subject = new BehaviorSubject<string>(this.load());

  constructor() {
    // a different user signs in (same browser session): re-publish so every screen re-reads its own limits
    effect(() => {
      this.auth.assignedCircles();
      if (!this.auth.isAuthenticated()) return;
      this.subject.next(this.subject.value);
    });
  }
  readonly circle$ = this.subject.pipe(map(v => this.allowed(v)), distinctUntilChanged());

  get circle(): string {
    return this.allowed(this.subject.value);
  }

  set(circle: string): void {
    const value = this.allowed(circle);
    this.subject.next(value);
    try {
      localStorage.setItem(KEY, value);
    } catch {
      /* the choice lasts until the page is reloaded */
    }
  }

  /** A limited user can only be on one of their own circles. */
  private allowed(circle: string): string {
    const allowed = this.auth.assignedCircles();
    if (!allowed) return circle;
    return allowed.includes(circle) ? circle : allowed[0];
  }

  private load(): string {
    try {
      return localStorage.getItem(KEY) || 'all';
    } catch {
      return 'all';
    }
  }
}
