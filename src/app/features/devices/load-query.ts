import { Signal, computed } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Observable, debounceTime, switchMap, tap } from 'rxjs';
import { Loadable, loadable } from '../../data/dop-load';

/**
 * One server request per change of the query (or of the reload counter). A newer request cancels the
 * older one, and the previous data stays on screen while the next loads. Call in an injection context.
 */
export function loadQuery<Q, R>(
  query: Signal<Q>,
  reload: Signal<number>,
  call: (q: Q) => Observable<R>,
  debounceMs = 0
): Signal<Loadable<R>> {
  let last: R | null = null;
  const trigger = computed(() => ({ q: query(), n: reload() }));
  return toSignal(
    toObservable(trigger).pipe(
      debounceTime(debounceMs),
      switchMap(({ q }) =>
        loadable(call(q), last).pipe(
          tap(s => {
            if (s.status === 'ready') last = s.data;
          })
        )
      )
    ),
    { initialValue: { status: 'loading', data: null, error: '' } as Loadable<R> }
  );
}
