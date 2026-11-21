import { Injectable } from '@angular/core';
import { BehaviorSubject } from 'rxjs';

const KEY = 'dop.circle';

/**
 * Which postal circle the screens show ("all" = every circle the user may see). The control room
 * of a circle sees only its own vehicles; a directorate user can switch between circles.
 * Demo: the choice is kept in this browser and the sample feed filters by it. The real feed will
 * filter on the server by what the user is allowed to see. A "division" level is not here: the
 * routes carry a circle only, so divisions need the India Post organisation data.
 */
@Injectable({ providedIn: 'root' })
export class DopScopeService {
  /** Circles to choose from. The feed fills this in. */
  circles: string[] = [];

  private readonly subject = new BehaviorSubject<string>(this.load());
  readonly circle$ = this.subject.asObservable();

  get circle(): string {
    return this.subject.value;
  }

  set(circle: string): void {
    this.subject.next(circle);
    try {
      localStorage.setItem(KEY, circle);
    } catch {
      /* the choice lasts until the page is reloaded */
    }
  }

  private load(): string {
    try {
      return localStorage.getItem(KEY) || 'all';
    } catch {
      return 'all';
    }
  }
}
