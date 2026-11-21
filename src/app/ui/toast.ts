import { ChangeDetectionStrategy, Component, inject, Injectable, signal } from '@angular/core';
import { CircleAlert, CircleCheck, Info, LucideAngularModule, TriangleAlert, X } from 'lucide-angular';

export type ToastKind = 'success' | 'error' | 'info' | 'warn';
interface ToastMsg {
  id: number;
  kind: ToastKind;
  text: string;
}

/** Short messages after an action. Keep the verb of the button: "Saved", "Acknowledged". */
@Injectable({ providedIn: 'root' })
export class ToastService {
  readonly items = signal<ToastMsg[]>([]);
  private n = 0;

  show(text: string, kind: ToastKind = 'info', ms = 4000): void {
    const id = ++this.n;
    this.items.update(a => [...a.slice(-2), { id, kind, text }]);
    if (ms > 0) setTimeout(() => this.dismiss(id), ms);
  }
  success(text: string): void { this.show(text, 'success'); }
  error(text: string): void { this.show(text, 'error', 7000); }
  dismiss(id: number): void { this.items.update(a => a.filter(t => t.id !== id)); }
}

@Component({
  selector: 'ui-toaster',
  standalone: true,
  imports: [LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-[min(24rem,calc(100vw-2rem))] -translate-x-1/2 flex-col gap-2" aria-live="polite">
      @for (t of toast.items(); track t.id) {
        <div class="pointer-events-auto flex items-start gap-3 rounded-lg border border-line bg-surface p-3 shadow-pop" [attr.role]="t.kind === 'error' ? 'alert' : 'status'">
          <lucide-icon [img]="icon(t.kind)" class="mt-0.5 h-5 w-5 shrink-0" [class]="color(t.kind)"></lucide-icon>
          <p class="min-w-0 flex-1 text-sm text-ink">{{ t.text }}</p>
          <button type="button" class="rounded p-0.5 text-ink-muted hover:text-ink" (click)="toast.dismiss(t.id)" aria-label="Dismiss">
            <lucide-icon [img]="x" class="h-4 w-4"></lucide-icon>
          </button>
        </div>
      }
    </div>
  `,
})
export class ToasterComponent {
  protected readonly toast = inject(ToastService);
  protected readonly x = X;
  protected icon(k: ToastKind) {
    return { success: CircleCheck, error: CircleAlert, info: Info, warn: TriangleAlert }[k];
  }
  protected color(k: ToastKind): string {
    return { success: 'text-good', error: 'text-bad', info: 'text-info', warn: 'text-warn' }[k];
  }
}
