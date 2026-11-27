import * as fs from 'node:fs';
import * as path from 'node:path';
import { Page } from '@playwright/test';

export type InteractionStatus = 'PASS' | 'FAIL' | 'NOT_TESTED' | 'BLOCKED';

export interface InteractionRecord {
  module: string;
  screen: string;
  route: string;
  control: string;
  type: string;
  role: string;
  expected: string;
  actual: string;
  status: InteractionStatus;
  evidence: string;
}

export interface OverflowingContainer {
  selector: string;
  scrollWidth: number;
  clientWidth: number;
  overflowPx: number;
}

export interface ClippedCard {
  selector: string;
  textPreview: string;
  scrollHeight: number;
  clientHeight: number;
  clipPx: number;
}

export interface OverlapFinding {
  elementA: string;
  elementB: string;
  intersectionWidth: number;
  intersectionHeight: number;
}

export interface VisualMeasurement {
  route: string;
  screen: string;
  viewport: string;
  theme: 'light' | 'dark';
  docScrollWidth: number;
  docClientWidth: number;
  docOverflowPx: number;
  headerHeight: number;
  sidebarWidth: number;
  overflowingContainers: OverflowingContainer[];
  clippedCards: ClippedCard[];
  overlaps: OverlapFinding[];
  screenshotPath: string;
  status: 'PASS' | 'FAIL';
  notes: string;
}

export interface A11yFinding {
  route: string;
  screen: string;
  check: string;
  status: 'PASS' | 'FAIL';
  details: string;
  evidence: string;
}

const PHASE2B_DIR = path.resolve(process.cwd(), 'qa-evidence', 'phase2b');
const SCREENSHOT_DIR = path.join(PHASE2B_DIR, 'screenshots');

function ensureDirs(): void {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
}

function readJson<T>(filePath: string): T[] {
  if (!fs.existsSync(filePath)) return [];
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T[];
  } catch {
    return [];
  }
}

function writeJson<T>(filePath: string, data: T[]): void {
  ensureDirs();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export function recordInteraction(moduleKey: string, entry: InteractionRecord): void {
  const filePath = path.join(PHASE2B_DIR, `interactions-${moduleKey}.json`);
  const list = readJson<InteractionRecord>(filePath);
  const idx = list.findIndex(
    x => x.route === entry.route && x.control === entry.control && x.role === entry.role
  );
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  writeJson(filePath, list);
}

export function recordVisual(entry: VisualMeasurement): void {
  const filePath = path.join(PHASE2B_DIR, 'visual-measurements.json');
  const list = readJson<VisualMeasurement>(filePath);
  const idx = list.findIndex(
    x => x.route === entry.route && x.viewport === entry.viewport && x.theme === entry.theme
  );
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  writeJson(filePath, list);
}

export function recordA11y(entry: A11yFinding): void {
  const filePath = path.join(PHASE2B_DIR, 'a11y-findings.json');
  const list = readJson<A11yFinding>(filePath);
  const idx = list.findIndex(x => x.route === entry.route && x.check === entry.check);
  if (idx >= 0) list[idx] = entry;
  else list.push(entry);
  writeJson(filePath, list);
}

export async function measurePageVisuals(
  page: Page,
  route: string,
  screen: string,
  viewport: { width: number; height: number },
  theme: 'light' | 'dark',
  screenshotSlug: string,
  extraChecks?: () => Promise<OverlapFinding[]>
): Promise<VisualMeasurement> {
  ensureDirs();
  const vpLabel = `${viewport.width}x${viewport.height}`;

  const metrics = await page.evaluate(() => {
    const docEl = document.documentElement;
    const header = document.querySelector('header');
    const sidebar = document.querySelector('aside[aria-label="Main navigation"]');
    const sidebarRect = sidebar ? sidebar.getBoundingClientRect() : null;
    const headerRect = header ? header.getBoundingClientRect() : null;

    const overflowingContainers: OverflowingContainer[] = [];
    const candidates = document.querySelectorAll(
      'main table, main .overflow-x-auto, main ui-grid, main ui-chart, main [role="region"]'
    );
    candidates.forEach(el => {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return;
      const cw = el.clientWidth;
      const sw = el.scrollWidth;
      if (cw > 0 && sw > cw + 2) {
        const tag = el.tagName.toLowerCase();
        const cls = (el.getAttribute('class') || '').split(/\s+/).slice(0, 3).join('.');
        overflowingContainers.push({
          selector: cls ? `${tag}.${cls}` : tag,
          scrollWidth: Math.round(sw),
          clientWidth: Math.round(cw),
          overflowPx: Math.round(sw - cw),
        });
      }
    });

    const clippedCards: ClippedCard[] = [];
    const fixedCards = document.querySelectorAll('main [class*="h-[340px]"], main .card, main ui-card > section');
    fixedCards.forEach(el => {
      const style = getComputedStyle(el);
      if (style.overflowY === 'auto' || style.overflowY === 'scroll') return;
      const ch = el.clientHeight;
      const sh = el.scrollHeight;
      if (ch > 0 && sh > ch + 4) {
        clippedCards.push({
          selector: el.tagName.toLowerCase(),
          textPreview: (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 60),
          scrollHeight: Math.round(sh),
          clientHeight: Math.round(ch),
          clipPx: Math.round(sh - ch),
        });
      }
    });

    return {
      docScrollWidth: Math.round(docEl.scrollWidth),
      docClientWidth: Math.round(docEl.clientWidth),
      docOverflowPx: Math.round(docEl.scrollWidth - docEl.clientWidth),
      headerHeight: headerRect ? Math.round(headerRect.height) : 0,
      sidebarWidth: sidebarRect && sidebarRect.right > 0 ? Math.round(sidebarRect.width) : 0,
      overflowingContainers: overflowingContainers.slice(0, 8),
      clippedCards: clippedCards.slice(0, 8),
    };
  });

  const overlaps: OverlapFinding[] = extraChecks ? await extraChecks() : [];
  const hasDefect =
    metrics.docOverflowPx > 2 ||
    metrics.overflowingContainers.length > 0 ||
    metrics.clippedCards.length > 0 ||
    overlaps.length > 0;

  const fileName = `${screenshotSlug}_${vpLabel}_${theme}.png`;
  const absShot = path.join(SCREENSHOT_DIR, fileName);
  const relShot = `qa-evidence/phase2b/screenshots/${fileName}`;
  await page.screenshot({ path: absShot, fullPage: false });

  const measurement: VisualMeasurement = {
    route,
    screen,
    viewport: vpLabel,
    theme,
    ...metrics,
    overlaps,
    screenshotPath: relShot,
    status: hasDefect ? 'FAIL' : 'PASS',
    notes: hasDefect
      ? [
          metrics.docOverflowPx > 2 ? `docOverflow=${metrics.docOverflowPx}px` : '',
          metrics.overflowingContainers.length
            ? `containerOverflow(${metrics.overflowingContainers.length})`
            : '',
          metrics.clippedCards.length ? `clippedCards(${metrics.clippedCards.length})` : '',
          overlaps.length ? `overlaps(${overlaps.length})` : '',
        ]
          .filter(Boolean)
          .join(', ')
      : 'No overflow, clipping, or overlap detected',
  };

  recordVisual(measurement);
  return measurement;
}

export async function runBasicA11yChecks(
  page: Page,
  route: string,
  screen: string
): Promise<void> {
  const res = await page.evaluate(() => {
    const mains = document.querySelectorAll('main').length;
    const h1 = document.querySelector('h1');
    const h1Text = h1 ? (h1.textContent || '').trim() : '';
    const title = document.title;
    const negTabButtons = Array.from(
      document.querySelectorAll('[role="button"][tabindex="-1"]')
    ).map(el => el.getAttribute('aria-label') || el.textContent?.trim() || el.tagName);
    const missingImgAlts = Array.from(document.querySelectorAll('img')).filter(
      img => !img.hasAttribute('alt')
    ).length;

    return { mains, h1Text, title, negTabButtons, missingImgAlts };
  });

  recordA11y({
    route,
    screen,
    check: 'Single <main> landmark',
    status: res.mains === 1 ? 'PASS' : 'FAIL',
    details: `<main> count = ${res.mains}`,
    evidence: `${route} DOM check`,
  });

  recordA11y({
    route,
    screen,
    check: 'Page <h1> heading present',
    status: res.h1Text.length > 0 ? 'PASS' : 'FAIL',
    details: res.h1Text ? `h1="${res.h1Text}"` : 'Missing non-empty <h1>',
    evidence: `${route} DOM check`,
  });

  recordA11y({
    route,
    screen,
    check: 'Keyboard-unreachable clear buttons ([role="button"][tabindex="-1"])',
    status: res.negTabButtons.length === 0 ? 'PASS' : 'FAIL',
    details:
      res.negTabButtons.length === 0
        ? 'None found'
        : `Found ${res.negTabButtons.length}: ${res.negTabButtons.join(', ')}`,
    evidence: `${route} DOM check`,
  });

  if (res.missingImgAlts > 0) {
    recordA11y({
      route,
      screen,
      check: 'Images have alt attribute',
      status: 'FAIL',
      details: `${res.missingImgAlts} <img> without alt`,
      evidence: `${route} DOM check`,
    });
  }
}
