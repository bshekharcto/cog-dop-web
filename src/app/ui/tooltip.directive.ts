import { Overlay, OverlayRef } from '@angular/cdk/overlay';
import { ComponentPortal } from '@angular/cdk/portal';
import { booleanAttribute, ChangeDetectionStrategy, Component, Directive, ElementRef, inject, input, OnDestroy } from '@angular/core';

/** The little dark label itself. */
@Component({
  selector: 'ui-tooltip-bubble',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div role="tooltip" class="bubble relative pointer-events-none whitespace-nowrap rounded-md bg-ink px-2.5 py-1.5 text-xs font-medium text-surface shadow-pop">
      <span class="absolute -left-1 top-1/2 h-2 w-2 -translate-y-1/2 rotate-45 bg-ink" aria-hidden="true"></span>
      {{ text() }}
    </div>
  `,
  styles: [
    `
      .bubble { animation: tip-in 0.12s ease-out; }
      @keyframes tip-in { from { opacity: 0; transform: translateX(-3px); } to { opacity: 1; transform: none; } }
    `,
  ],
})
export class TooltipBubbleComponent {
  readonly text = input('');
}

/**
 * A tooltip that opens to the right of an element on hover or keyboard focus, and goes away on leave,
 * blur, click or Esc. Use `[uiTooltipDisabled]` to switch it off (for example when the label is already
 * written next to the icon). The element should also carry its own aria-label when it shows only an icon.
 */
@Directive({
  selector: '[uiTooltip]',
  standalone: true,
  host: {
    '(mouseenter)': 'schedule()',
    '(focus)': 'schedule()',
    '(mouseleave)': 'hide()',
    '(blur)': 'hide()',
    '(click)': 'hide()',
    '(keydown.escape)': 'hide()',
  },
})
export class TooltipDirective implements OnDestroy {
  readonly uiTooltip = input.required<string>();
  readonly uiTooltipDisabled = input(false, { transform: booleanAttribute });

  private readonly overlay = inject(Overlay);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private ref: OverlayRef | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private destroyed = false;

  protected schedule(): void {
    if (this.destroyed || this.uiTooltipDisabled() || !this.uiTooltip() || this.ref) return;
    if (this.timer) clearTimeout(this.timer);
    // a short pause, so moving the mouse down the menu does not flash a label on every icon
    this.timer = setTimeout(() => this.show(), 120);
  }

  private show(): void {
    this.timer = null;
    if (this.destroyed || !this.host.nativeElement.isConnected || this.ref || this.uiTooltipDisabled()) return;
    const ref = this.overlay.create({
      positionStrategy: this.overlay
        .position()
        .flexibleConnectedTo(this.host)
        .withPositions([
          { originX: 'end', originY: 'center', overlayX: 'start', overlayY: 'center', offsetX: 10 },
          { originX: 'start', originY: 'center', overlayX: 'end', overlayY: 'center', offsetX: -10 },
        ]),
      scrollStrategy: this.overlay.scrollStrategies.close(),
      panelClass: 'ui-tooltip-panel',
    });
    const bubble = ref.attach(new ComponentPortal(TooltipBubbleComponent));
    bubble.setInput('text', this.uiTooltip());
    this.ref = ref;
  }

  protected hide(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.ref?.dispose();
    this.ref = null;
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.hide();
  }
}
