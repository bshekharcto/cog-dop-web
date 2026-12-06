import { Observable, catchError, map, of, startWith } from 'rxjs';
import { errText } from './dop-format';

/**
 * The state of one request, for a screen: loading (with the previous data kept so a refresh does
 * not blank the screen), ready, or failed. Pair it with <dop-state>.
 *
 *   rows$ = filters$.pipe(
 *     debounceTime(200),
 *     switchMap(f => loadable(this.feed.trips(f)))
 *   );
 *   <dop-state [status]="(rows$ | async)?.status" ...>
 */
export interface Loadable<T> {
  status: 'loading' | 'ready' | 'error';
  data: T | null;
  error: string;
}

/** Why a screen could not load: a 403 is a permission problem, not a connection one. */
function loadErrText(e: unknown): string {
  return (e as { status?: number } | null)?.status === 403 ? 'You do not have permission to view this section.' : errText(e);
}

export function loadable<T>(source: Observable<T>, previous: T | null = null): Observable<Loadable<T>> {
  return source.pipe(
    map(data => ({ status: 'ready' as const, data, error: '' })),
    catchError((e: unknown) =>
      of({ status: 'error' as const, data: previous, error: loadErrText(e) })
    ),
    startWith({ status: 'loading' as const, data: previous, error: '' })
  );
}
