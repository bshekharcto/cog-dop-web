import { computed, effect, Injectable, signal } from '@angular/core';
import type { HiDict } from './hi/types';

export type Lang = 'en' | 'hi';
const KEY = 'dop.lang';

/** Words that stay as they are (names, codes, units shown on their own). */
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'TEXTAREA', 'CODE', 'PRE', 'NOSCRIPT', 'CANVAS', 'SVG']);

function initial(): Lang {
  try {
    const v = localStorage.getItem(KEY);
    if (v === 'en' || v === 'hi') return v;
  } catch {
    /* storage blocked */
  }
  return 'en';
}

const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

interface Pattern {
  re: RegExp;
  to: string;
}

/**
 * English / Hindi for the whole portal. The screens are written in English; in Hindi mode the text
 * on the page is looked up in a dictionary (exact sentence, then sentence patterns with {} for the
 * changing parts, then rules for dates and units) and replaced, and kept in step with the page as
 * it changes. Anything not in the dictionary stays English, and in `ng serve` it is listed by
 * `window.__i18nMissing()` so the dictionary can be completed.
 * Marks: put `translate="no"` on an element to leave its text alone.
 */
@Injectable({ providedIn: 'root' })
export class I18nService {
  readonly lang = signal<Lang>(initial());
  readonly isHindi = computed(() => this.lang() === 'hi');

  /** The Hindi dictionary is a separate download: it is fetched the first time Hindi is chosen. */
  readonly ready = signal(false);
  private exact = new Map<string, string>();
  private patterns: Pattern[] = [];
  private places: HiDict = {};
  private rules: [RegExp, string | ((...m: string[]) => string)][] = [];
  private loading: Promise<void> | null = null;

  /** One expression for every place name, longest first, matched as whole words. */
  private placeRe: RegExp | null = null;

  private load(): Promise<void> {
    return (this.loading ??= import('./hi').then(m => {
      this.exact = new Map(Object.entries(m.HI_EXACT).map(([k, v]) => [collapse(k), v]));
      this.patterns = Object.entries(m.HI_PATTERNS)
        .map(([k, v]) => ({
          re: new RegExp('^' + collapse(k).replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\}/g, '(.+?)') + '$'),
          to: v,
        }))
        // longer patterns first, so "{} of {} vehicles" wins over "{} vehicles"
        .sort((a, b) => b.re.source.length - a.re.source.length);
      this.places = m.HI_PLACES;
      this.rules = m.HI_RULES;
      const names = Object.keys(m.HI_PLACES).sort((a, b) => b.length - a.length);
      this.placeRe = names.length ? new RegExp('(?<![A-Za-z])(' + names.map(n => n.replace(/[.*+?^${}()|[\]\\]/g, c => '\\' + c)).join('|') + ')(?![A-Za-z])', 'g') : null;
      this.ready.set(true);
    }));
  }

  private observer: MutationObserver | null = null;
  /** Original English of every text node / attribute we changed, and what we wrote, so we can undo and not loop. */
  private readonly textRec = new WeakMap<Node, { orig: string; out: string }>();
  private readonly attrRec = new WeakMap<Element, Map<string, { orig: string; out: string }>>();
  private readonly touchedText = new Set<WeakRef<Node>>();
  private readonly touchedAttr = new Set<WeakRef<Element>>();
  readonly missing = new Set<string>();

  constructor() {
    effect(() => {
      const l = this.lang();
      document.documentElement.lang = l;
      try {
        localStorage.setItem(KEY, l);
      } catch {
        /* the choice lasts until the page is reloaded */
      }
      // wait one tick so the screen that is being drawn is in the page
      if (l === 'hi') void this.load().then(() => this.start());
      else this.stop();
    });
    if (typeof window !== 'undefined') {
      (window as unknown as { __i18nMissing: () => string[] }).__i18nMissing = () => [...this.missing].sort();
    }
  }

  set(l: Lang): void {
    this.lang.set(l);
  }

  /** The Hindi for one piece of text (or the text itself when there is none, or in English mode). */
  t(text: string): string {
    return this.isHindi() && this.ready() ? this.translate(text) : text;
  }

  /** Translate one string: dictionary, then patterns, then date and unit rules. */
  translate(text: string): string {
    if (!this.ready()) return text;
    const core = collapse(text);
    if (!core || !/[A-Za-z]/.test(core)) return text;
    const hit = this.lookup(core);
    // the dictionary may leave a unit such as "5 min" in English: rules turn it into Hindi
    if (hit !== null) return this.keepEdges(text, this.applyRules(hit));
    const ruled = this.applyRules(core);
    if (/[A-Za-z]{2,}/.test(ruled)) this.noteMissing(core);
    return ruled !== core ? this.keepEdges(text, ruled) : text;
  }

  private lookup(core: string): string | null {
    const e = this.exact.get(core);
    if (e !== undefined) return e;
    for (const p of this.patterns) {
      const m = p.re.exec(core);
      if (m) {
        let i = 0;
        // every captured piece is translated on its own (it may be a known word or a number)
        return p.to.replace(/\{\}/g, () => {
          const part = m[++i] ?? '';
          const inner = this.exact.get(part) ?? this.applyRules(part);
          return inner;
        });
      }
    }
    // sentence made of several known sentences ("Open alerts. Closed today.") is left alone on purpose
    return null;
  }

  /** Dates and units that appear inside any text. */
  private applyRules(s: string): string {
    // "Rash turn ×5 Long stoppage ×3": each label is looked up on its own
    let out = s.replace(/(^|(?<=\d) )([A-Za-z][^×]*?) ×(\d+)/g, (_m, pre: string, label: string, n: string) => pre + (this.exact.get(label.trim()) ?? label) + ' ×' + n);
    if (this.placeRe) out = out.replace(this.placeRe, m => this.places[m] ?? m);
    for (const [re, to] of this.rules) out = typeof to === 'string' ? out.replace(re, to) : out.replace(re, to as (...a: string[]) => string);
    return out;
  }

  private noteMissing(core: string): void {
    if (core.length > 1 && !/^[\W\d_]+$/.test(core)) this.missing.add(core);
  }

  private keepEdges(original: string, translated: string): string {
    const lead = /^\s*/.exec(original)?.[0] ?? '';
    const trail = /\s*$/.exec(original)?.[0] ?? '';
    return lead + translated + trail;
  }

  // ----------------------------------------------------------------- page ---------------------------

  private start(): void {
    if (typeof document === 'undefined') return;
    this.walk(document.body);
    if (this.observer) return;
    this.observer = new MutationObserver(list => {
      if (!this.isHindi()) return;
      for (const m of list) {
        if (m.type === 'childList') m.addedNodes.forEach(n => this.walk(n));
        else if (m.type === 'characterData') this.text(m.target);
        else if (m.type === 'attributes' && m.target instanceof Element && m.attributeName) this.attr(m.target, m.attributeName);
      }
    });
    this.observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['placeholder', 'title', 'aria-label', 'alt'],
    });
  }

  private stop(): void {
    this.observer?.disconnect();
    this.observer = null;
    for (const ref of this.touchedText) {
      const n = ref.deref();
      const rec = n && this.textRec.get(n);
      if (n && rec && n.nodeValue === rec.out) n.nodeValue = rec.orig;
    }
    for (const ref of this.touchedAttr) {
      const el = ref.deref();
      const recs = el && this.attrRec.get(el);
      if (el && recs) for (const [name, rec] of recs) if (el.getAttribute(name) === rec.out) el.setAttribute(name, rec.orig);
    }
    this.touchedText.clear();
    this.touchedAttr.clear();
  }

  private skip(el: Element | null): boolean {
    for (let e = el; e; e = e.parentElement) {
      if (SKIP_TAGS.has(e.tagName.toUpperCase()) || e.getAttribute('translate') === 'no' || e.classList.contains('notranslate')) return true;
    }
    return false;
  }

  private walk(root: Node): void {
    if (root.nodeType === Node.TEXT_NODE) return this.text(root);
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    const el = root as Element;
    if (this.skip(el)) return;
    this.attrs(el);
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let n: Node | null = tw.nextNode();
    while (n) {
      if (n.nodeType === Node.TEXT_NODE) this.text(n);
      else this.attrs(n as Element);
      n = tw.nextNode();
    }
  }

  private text(node: Node): void {
    const cur = node.nodeValue ?? '';
    const rec = this.textRec.get(node);
    if (rec && cur === rec.out) return; // our own change
    if (this.skip(node.parentElement)) return;
    const out = this.translate(cur);
    if (out !== cur) {
      this.textRec.set(node, { orig: cur, out });
      this.touchedText.add(new WeakRef(node));
      node.nodeValue = out;
    }
  }

  private attrs(el: Element): void {
    if (this.skip(el)) return;
    for (const name of ['placeholder', 'title', 'aria-label', 'alt']) if (el.hasAttribute(name)) this.attr(el, name);
  }

  private attr(el: Element, name: string): void {
    const cur = el.getAttribute(name) ?? '';
    const recs = this.attrRec.get(el);
    if (recs?.get(name)?.out === cur) return;
    const out = this.translate(cur);
    if (out !== cur) {
      const m = recs ?? new Map();
      m.set(name, { orig: cur, out });
      this.attrRec.set(el, m);
      this.touchedAttr.add(new WeakRef(el));
      el.setAttribute(name, out);
    }
  }
}
