import { test, expect, Page } from '@playwright/test';
import { DEMO_ACCOUNTS, loginAs } from '../fixtures/auth.fixture';

// BUG-25: the floating 30-minute status-review prompt must never cover or swallow clicks meant for the
// screen underneath. Demo session: the prompt is due as soon as the shift log loads.
const SHOT = 'qa-evidence/bug25';
const prompt = (page: Page) => page.locator('app-shift-review-prompt [role="status"]');
const panel = (page: Page) => page.locator('app-shift-review-prompt [role="group"]');
const pill = (page: Page) => prompt(page).locator('> button');

async function open(page: Page, w: number, h: number, path = '/control-room') {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
  await page.setViewportSize({ width: w, height: h });
  await loginAs(page, DEMO_ACCOUNTS[0]);
  await page.goto(path);
  await expect(prompt(page)).toBeVisible();
  return errors;
}

async function selectVehicle(page: Page) {
  const row = page.locator('app-vehicle-list button').first();
  const toggle = page.getByRole('button', { name: /Show fleet/ });
  await row.or(toggle).first().waitFor();
  if (!(await row.isVisible())) await toggle.click(); // narrow screens keep the list behind a toggle
  await row.click();
  await expect(page.locator('app-vehicle-detail')).toBeVisible();
}

/** Controls of the open vehicle panel that the prompt must not sit on top of. */
async function coveredControls(page: Page) {
  return page.locator('app-vehicle-detail').evaluate(root => {
    const out: string[] = [];
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('button, a, input, select'))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > innerHeight) continue;
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (hit && !el.contains(hit) && !hit.contains(el)) out.push(`${(el.textContent || el.getAttribute('aria-label') || el.tagName).trim().slice(0, 30)} <- ${hit.closest('[role="status"]') ? 'PROMPT' : hit.tagName}`);
    }
    return out;
  });
}

test.describe('BUG-25 status-review prompt does not block the screen', () => {
  for (const [w, h] of [[1024, 768], [1280, 720], [1366, 768], [1920, 1080], [768, 1024]]) {
    test(`vehicle panel controls are all clickable at ${w}x${h}`, async ({ page }) => {
      const errors = await open(page, w, h);
      await selectVehicle(page);
      await page.screenshot({ path: `${SHOT}-detail-${w}x${h}.png` });
      expect(await coveredControls(page)).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test('the prompt is a header button: closed by default, in the header, nothing floats over the page', async ({ page }) => {
    await open(page, 1280, 720);
    await expect(panel(page)).toHaveCount(0);
    const b = await pill(page).boundingBox();
    expect(b!.y + b!.height).toBeLessThanOrEqual(66);          // inside the 64px header
    await page.screenshot({ path: `${SHOT}-header-pill.png` });
  });

  test('open it: form works, Escape / outside click / Close all dismiss, Submit saves once', async ({ page }) => {
    await open(page, 1280, 720);
    await pill(page).click();
    await expect(panel(page)).toBeVisible();
    await expect(pill(page)).toHaveAttribute('aria-expanded', 'true');
    await page.screenshot({ path: `${SHOT}-panel-open.png` });
    await page.keyboard.press('Escape');                   // focus is on the pill, which is inside the wrapper
    await expect(panel(page)).toHaveCount(0);
    await pill(page).click();
    await page.locator('main').click({ position: { x: 5, y: 300 }, force: true });
    await expect(panel(page)).toHaveCount(0);                  // outside click closes
    await pill(page).click();
    await panel(page).getByRole('button', { name: 'Close review prompt' }).click();
    await expect(panel(page)).toHaveCount(0);
    await expect(pill(page)).toBeVisible();                    // still due: closing is not submitting

    await pill(page).click();
    const submit = panel(page).getByRole('button', { name: 'Submit review' });
    await expect(submit).toBeDisabled();
    await panel(page).locator('input').fill('Checked offline vans');
    await submit.dblclick();
    await expect(page.getByText('30-minute status review saved to shift register').first()).toBeVisible();
    await expect(page.getByText('30-minute status review saved to shift register')).toHaveCount(1); // one save, one toast
    await expect(prompt(page)).toHaveCount(0);
  });

  test('open panel: clicks do not pass through it, and the screen below is usable again once closed', async ({ page }) => {
    await open(page, 1280, 720);
    await selectVehicle(page);
    await pill(page).click();
    const b = (await panel(page).boundingBox())!;
    const hit = await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('app-shift-review-prompt'), { x: b.x + b.width / 2, y: b.y + b.height / 2 });
    expect(hit).toBe(true);                                    // the panel itself takes the click
    await panel(page).getByRole('button', { name: 'Close review prompt' }).click(); // not Escape: on the Control Room that also clears the selection (BUG-16b)
    expect(await coveredControls(page)).toEqual([]);
  });

  test('Open shift register link navigates and closes the panel', async ({ page }) => {
    await open(page, 1280, 720);
    await pill(page).click();
    await panel(page).getByRole('link', { name: 'Open shift register' }).click();
    await expect(page).toHaveURL(/\/alerts\/shift-log/);
    await expect(panel(page)).toHaveCount(0);
  });

  test('narrow phone width: pill and panel stay on screen', async ({ page }) => {
    await open(page, 390, 800);
    await pill(page).click();
    const b = (await panel(page).boundingBox())!;
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(390);
    await page.screenshot({ path: `${SHOT}-panel-390.png` });
  });

  test('other pages: the prompt covers no control on Alerts, Devices or Reports at 1024x768', async ({ page }) => {
    await open(page, 1024, 768);
    for (const path of ['/alerts', '/devices', '/reports/schedules', '/settings/access-control']) {
      await page.goto(path);
      await expect(prompt(page)).toBeVisible();
      const box = await prompt(page).boundingBox();
      const hits = await page.evaluate(b => {
        const out: string[] = [];
        for (const el of Array.from(document.querySelectorAll<HTMLElement>('main button, main a, main input, main select'))) {
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0 || r.bottom < 0 || r.top > innerHeight) continue;
          if (r.right > b!.x && r.left < b!.x + b!.width && r.bottom > b!.y && r.top < b!.y + b!.height) out.push((el.textContent || el.tagName).trim().slice(0, 25));
        }
        return out;
      }, box);
      expect(hits, `${path} controls under the prompt`).toEqual([]);
    }
  });
});
