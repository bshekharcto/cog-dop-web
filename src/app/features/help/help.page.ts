import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ArrowLeft, ArrowRight, LucideAngularModule, Search } from 'lucide-angular';
import { HELP_ARTICLES, HELP_CATEGORIES, HELP_FAQ, HELP_VIDEOS, HelpArticle } from '../../data/help-content';
import { BadgeComponent, CardComponent, EmptyStateComponent } from '../../ui';

/** The help text still holds the old portal's addresses; these are the matching screens in this app. */
const LINKS: Record<string, string> = {
  '/dop-dashboard': '/dashboard',
  '/dop-trips': '/trips',
  '/dop-trips/list': '/trips/list',
  '/dop-trips/available': '/trips/available',
  '/dop-live-map': '/control-room',
  '/alert/home': '/alerts',
  '/dop-incidents': '/alerts/register',
  '/dop-devices': '/devices',
  '/configuration/home/dop-alert-rules': '/settings/alert-rules',
  '/configuration/home/dop-privacy': '/settings/privacy',
  '/configuration/home/dop-audit-log': '/settings/audit-log',
};

@Component({
  selector: 'app-help-page',
  standalone: true,
  imports: [RouterLink, BadgeComponent, CardComponent, EmptyStateComponent, LucideAngularModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page">
      <div class="relative max-w-2xl">
        <lucide-icon [img]="icons.search" class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"></lucide-icon>
        <label class="sr-only" for="help-q">Search the help articles</label>
        <input id="help-q" class="input pl-9" type="search" placeholder="Search help articles and questions" autocomplete="off" [value]="term()" (input)="search($event)" />
      </div>

      <div class="grid gap-6 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav class="h-fit rounded-xl border border-line bg-surface p-2 shadow-card lg:sticky lg:top-4" aria-label="Help topics">
          <button type="button" [class]="topicClass(!cat() && !term() && !article())" (click)="showAll()">
            <span>All topics</span><span class="tabular-nums text-ink-muted">{{ articles.length }}</span>
          </button>
          @for (c of cats; track c.id) {
            <button type="button" [class]="topicClass(activeCat() === c.id)" [attr.aria-current]="activeCat() === c.id ? 'true' : null" (click)="showCat(c.id)">
              <span>{{ c.title }}<span class="block text-xs font-normal text-ink-muted">{{ c.blurb }}</span></span>
              <span class="tabular-nums text-ink-muted">{{ count(c.id) }}</span>
            </button>
          }
        </nav>

        <main id="help-main" class="min-w-0">
          @if (article(); as a) {
            <article class="rounded-xl border border-line bg-surface p-6 shadow-card sm:p-8" aria-labelledby="art-title">
              <button type="button" class="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-red hover:underline" (click)="back(a)">
                <lucide-icon [img]="icons.back" class="h-4 w-4"></lucide-icon> Back to {{ catTitle(a.category) }}
              </button>
              <div class="max-w-[68ch]">
                <ui-badge tone="neutral" [dot]="false">{{ catTitle(a.category) }}</ui-badge>
                <h2 id="art-title" class="mt-3 text-2xl font-semibold leading-tight text-ink">{{ a.title }}</h2>
                <p class="mt-2 text-base text-ink-2">{{ a.summary }}</p>
                <div class="mt-5 space-y-4 text-[15px] leading-7 text-ink">
                  @for (p of a.text; track $index) { <p>{{ p }}</p> }
                </div>
                @if (a.steps?.length) {
                  <h3 class="mt-8 text-lg font-semibold text-ink">Steps</h3>
                  <ol class="mt-3 list-decimal space-y-2 pl-5 text-[15px] leading-7 text-ink marker:font-semibold marker:text-ink-muted">
                    @for (s of a.steps; track $index) { <li>{{ s }}</li> }
                  </ol>
                }
                @if (a.open) {
                  <a class="btn btn-primary mt-8" [routerLink]="link(a.open.link)">{{ a.open.label }} <lucide-icon [img]="icons.next" class="h-4 w-4"></lucide-icon></a>
                }
                @if (related(a).length) {
                  <h3 class="mt-10 border-t border-line pt-6 text-lg font-semibold text-ink">Related articles</h3>
                  <ul class="mt-3 divide-y divide-line-soft">
                    @for (r of related(a); track r.id) {
                      <li><button type="button" class="block w-full py-3 text-left hover:bg-canvas" (click)="open(r)">
                        <span class="block text-sm font-medium text-ink">{{ r.title }}</span>
                        <span class="block text-sm text-ink-muted">{{ r.summary }}</span>
                      </button></li>
                    }
                  </ul>
                }
              </div>
            </article>
          } @else {
            <ui-card [title]="heading()" [subtitle]="matches().length + (matches().length === 1 ? ' article' : ' articles')">
              @if (matches().length === 0 && faqMatches().length === 0) {
                <ui-empty title="No article found" text="Try fewer or other words, or choose a topic on the left." />
              } @else {
                <ul class="divide-y divide-line-soft">
                  @for (a of matches(); track a.id) {
                    <li><button type="button" class="block w-full px-1 py-3 text-left hover:bg-canvas" (click)="open(a)">
                      <span class="flex flex-wrap items-center gap-2">
                        <span class="text-sm font-medium text-ink">{{ a.title }}</span>
                        @if (!activeCat() || term()) { <ui-badge tone="neutral" [dot]="false">{{ catTitle(a.category) }}</ui-badge> }
                      </span>
                      <span class="mt-0.5 block max-w-[70ch] text-sm text-ink-muted">{{ a.summary }}</span>
                    </button></li>
                  }
                </ul>
              }
            </ui-card>

            @if (term() ? faqMatches().length : !cat()) {
              <ui-card class="mt-4 block" title="Frequently asked questions">
                <div class="max-w-[72ch] divide-y divide-line-soft">
                  @for (f of faqMatches(); track f.q) {
                    <details class="group py-3">
                      <summary class="cursor-pointer list-none text-sm font-medium text-ink">{{ f.q }}</summary>
                      <p class="mt-2 text-sm leading-6 text-ink-2">{{ f.a }}</p>
                    </details>
                  }
                </div>
              </ui-card>
            }

            @if (!term() && !cat()) {
              <div class="mt-4 grid gap-4 md:grid-cols-2">
                <ui-card title="Video tutorials" subtitle="Added at go-live.">
                  <ul class="space-y-3">
                    @for (v of videos; track v.title) {
                      <li><span class="block text-sm font-medium text-ink">{{ v.title }}</span><span class="block text-xs text-ink-muted">{{ v.about }}</span></li>
                    }
                  </ul>
                </ui-card>
                <ui-card title="User manual and support">
                  <p class="max-w-[60ch] text-sm text-ink-2">The user manual covers hardware use, screens and troubleshooting. It is supplied at handover.</p>
                  <p class="mt-3 max-w-[60ch] text-sm text-ink-2">For a faulty device, raise a vendor ticket from Device health. Support phone and email are added at go-live.</p>
                  <a class="btn btn-secondary mt-4" routerLink="/devices">Open device health</a>
                </ui-card>
              </div>
            }
          }
        </main>
      </div>
    </div>
  `,
})
export class HelpPage {
  private readonly route = inject(ActivatedRoute);

  readonly articles = HELP_ARTICLES;
  readonly cats = HELP_CATEGORIES;
  readonly videos = HELP_VIDEOS;
  readonly icons = { search: Search, back: ArrowLeft, next: ArrowRight };

  readonly term = signal('');
  readonly cat = signal('');
  readonly articleId = signal('');

  readonly article = computed(() => this.articles.find(a => a.id === this.articleId()) ?? null);
  readonly activeCat = computed(() => (this.term() ? '' : this.cat()));

  readonly matches = computed<HelpArticle[]>(() => {
    const words = this.term().toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      return this.articles.filter(a => {
        const hay = [a.title, a.summary, ...a.text, ...(a.steps ?? [])].join(' ').toLowerCase();
        return words.every(w => hay.includes(w));
      });
    }
    return this.cat() ? this.articles.filter(a => a.category === this.cat()) : this.articles;
  });

  readonly faqMatches = computed(() => {
    const words = this.term().toLowerCase().split(/\s+/).filter(Boolean);
    return words.length ? HELP_FAQ.filter(f => words.every(w => (f.q + ' ' + f.a).toLowerCase().includes(w))) : HELP_FAQ;
  });

  readonly heading = computed(() =>
    this.term() ? `Results for "${this.term()}"` : this.cat() ? this.catTitle(this.cat()) : 'All articles'
  );

  constructor() {
    const p = this.route.snapshot.queryParamMap;
    this.term.set(p.get('q') ?? '');
    this.cat.set(p.get('cat') ?? '');
    this.articleId.set(p.get('article') ?? '');
  }

  topicClass(on: boolean): string {
    return 'flex w-full items-start justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium transition-colors ' + (on ? 'bg-red-wash text-red' : 'text-ink hover:bg-line-soft');
  }
  catTitle(id: string): string { return this.cats.find(c => c.id === id)?.title ?? ''; }
  count(id: string): number { return this.articles.filter(a => a.category === id).length; }
  link(l: string): string { return LINKS[l] ?? '/dashboard'; }
  related(a: HelpArticle): HelpArticle[] {
    return this.articles.filter(x => x.category === a.category && x.id !== a.id).slice(0, 4);
  }

  search(e: Event): void {
    this.term.set((e.target as HTMLInputElement).value);
    this.articleId.set('');
  }
  showAll(): void { this.term.set(''); this.cat.set(''); this.articleId.set(''); }
  showCat(id: string): void { this.term.set(''); this.cat.set(id); this.articleId.set(''); }
  open(a: HelpArticle): void { this.articleId.set(a.id); scrollTo({ top: 0 }); }
  back(a: HelpArticle): void { this.articleId.set(''); if (!this.term()) this.cat.set(a.category); }
}
