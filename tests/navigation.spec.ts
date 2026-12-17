import { expect, test } from '@playwright/test';
import { getPage, groups, homepage, pages } from '../src/content/site';

// Navigation checks should not open connections to the real Pi.
test.beforeEach(async ({ page }) => {
  await page.routeWebSocket('wss://rf.postoccupancy.com', () => {});
});

test('the root redirects temporarily to the configured homepage', async ({ page, request }) => {
  const response = await request.get('/', { maxRedirects: 0 });
  expect(response.status()).toBe(307);
  expect(response.headers().location).toBe(homepage);
  await page.goto('/');
  await expect(page).toHaveURL(homepage);
  await expect(page).toHaveTitle(`${getPage(homepage).title} | Post Occupancy Media`);
});

test('all named routes render their title, breadcrumbs, and selected navigation', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const entry of pages) {
    const response = await page.goto(entry.href);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle(`${entry.title} | Post Occupancy Media`);
    const nav = page.getByRole('navigation', { name: 'Main navigation' });
    const breadcrumb = page.getByRole('navigation', { name: 'Breadcrumb', exact: true });
    await expect(nav.getByRole('link', { name: entry.title, exact: true })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { level: 1, name: entry.title, exact: true })).toBeVisible();
    const section = groups.find((group) => group.items.some((item) =>
      item.href === entry.href || item.children?.some((child) => child.href === entry.href)
    ));
    if (entry.href.startsWith('/lab/dsp-for-artists/')) {
      await expect(breadcrumb).toHaveText(`Lab/DSP for Artists/${entry.title}`);
      await expect(breadcrumb.locator('.MuiBreadcrumbs-separator')).toHaveCount(2);
      await expect(breadcrumb).toContainText(entry.title);
    } else {
      await expect(breadcrumb).toHaveText(`${section!.title}/${entry.title}`);
    }
  }
  expect(errors).toEqual([]);
});

test('sections collapse and active sections reopen on history navigation', async ({ page }) => {
  await page.goto('/nodes/indoor-sky');
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  const sensors = nav.getByRole('button', { name: 'Sensors', exact: true });
  await sensors.click();
  await expect(sensors).toHaveAttribute('aria-expanded', 'false');
  await expect(nav.getByRole('link', { name: 'Indoor Sky' })).not.toBeVisible();
  await nav.getByRole('link', { name: 'Spectral Weather', exact: true }).click();
  await expect(page).toHaveURL('/interfaces/spectral-visualizer');
  await expect(page.getByRole('navigation', { name: 'Breadcrumb', exact: true })).toHaveText('Interfaces/Spectral Weather');
  await page.goBack();
  await expect(sensors).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('link', { name: 'Indoor Sky' })).toBeVisible();
  await page.getByRole('link', { name: 'Post Occupancy Media', exact: true }).click();
  await expect(page).toHaveURL(homepage);
  await expect(page).toHaveTitle(`${getPage(homepage).title} | Post Occupancy Media`);
  await expect(nav.getByRole('link', { name: getPage(homepage).title, exact: true })).toHaveAttribute('aria-current', 'page');
});

test('collapsing the sidebar releases the full viewport width and retains a keyboard control', async ({ page }) => {
  await page.goto('/interfaces/spectral-visualizer');
  const main = page.getByRole('main');
  const before = await main.boundingBox();
  await page.getByRole('button', { name: 'Collapse navigation', exact: true }).click();
  const opener = page.getByRole('button', { name: 'Open navigation', exact: true });
  await expect(opener).toBeFocused();
  const after = await main.boundingBox();
  expect(after?.x).toBe(0);
  expect(after!.width).toBe(page.viewportSize()!.width);
  expect(after!.width - before!.width).toBe(280);
  await opener.press('Enter');
  await expect(page.getByRole('button', { name: 'Collapse navigation', exact: true })).toBeFocused();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
});

test('mobile drawer closes after navigation and with Escape without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const opener = page.getByRole('button', { name: 'Open navigation', exact: true });
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).not.toBeVisible();
  await opener.click();
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await nav.getByRole('link', { name: 'Microphone', exact: true }).click();
  await expect(page).toHaveURL('/interfaces/microphone-visualizer');
  await expect(nav).not.toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Microphone' })).toBeVisible();
  await opener.click();
  await expect(nav).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(nav).not.toBeVisible();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('unknown routes render a real 404', async ({ page }) => {
  const response = await page.goto('/not-a-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.getByRole('link', { name: 'Return home' }).click();
  await expect(page).toHaveURL(homepage);
  await expect(page).toHaveTitle(`${getPage(homepage).title} | Post Occupancy Media`);
});

test('removed pages are absent and moved pages preserve useful legacy links', async ({ page }) => {
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await page.goto('/');
  await expect(nav.getByRole('button', { name: 'Hubs', exact: true })).toHaveCount(0);
  for (const name of ['Notes', 'Weather Music', 'Time Series Observatory', 'Weather Brain']) await expect(nav.getByText(name, { exact: true })).toHaveCount(0);
  for (const route of ['/lab/notes', '/instruments/supercollider-compositions', '/instruments/weather-music', '/interfaces/apartment-observatory', '/hubs/weather-brain']) {
    expect((await page.goto(route))?.status()).toBe(404);
  }
  await page.goto('/hubs/electric-sea');
  await expect(page).toHaveURL('/interfaces/electric-sea');
  await page.goto('/lab/dsp-for-artists');
  await expect(page).toHaveURL('/lab/dsp-for-artists');
});

test('workspaces use fixed 320px side panels and collapsing comments expands only the canvas', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  for (const route of ['/instruments/wave-interference', '/lab/dsp-for-artists/audio-processing']) {
    await page.goto(route);
    const panels = page.locator('#main-content aside');
    const comments = panels.first();
    const controls = panels.last();
    if (route.includes('wave-interference')) {
      await expect(comments.getByRole('button', { name: 'Show comments' })).toBeVisible();
      await comments.getByRole('button', { name: 'Show comments' }).click();
    }
    await expect(comments.getByRole('button', { name: 'Hide comments' })).toBeVisible();
    const beforeToggle = await comments.getByRole('button', { name: 'Hide comments' }).boundingBox();
    const beforeComments = await comments.boundingBox();
    const beforeControls = await controls.boundingBox();
    expect(Math.round(beforeComments!.width)).toBe(320);
    expect(Math.round(beforeControls!.width)).toBe(320);
    await comments.getByRole('button', { name: 'Hide comments' }).click();
    await expect(comments.getByRole('button', { name: 'Show comments' })).toBeVisible();
    const afterToggle = await comments.getByRole('button', { name: 'Show comments' }).boundingBox();
    expect(afterToggle!.y).toBe(beforeToggle!.y);
    const afterComments = await comments.boundingBox();
    const afterControls = await controls.boundingBox();
    expect(Math.round(afterComments!.width)).toBe(36);
    expect(Math.round(afterControls!.width)).toBe(320);
    expect(Math.round(afterControls!.x)).toBe(Math.round(beforeControls!.x));
    await comments.getByRole('button', { name: 'Show comments' }).click();
    await expect(comments.getByRole('button', { name: 'Hide comments' })).toBeVisible();
    expect(Math.round((await comments.boundingBox())!.width)).toBe(320);
  }
});

test('MDX prose surrounds a working React wave explorer', async ({ page }) => {
  await page.goto('/lab/dsp-for-artists');
  await expect(page.getByRole('heading', { name: 'Frequency and amplitude', exact: true })).toBeVisible();
  const explorer = page.getByRole('region', { name: 'Wave explorer' });
  const frequency = explorer.getByRole('slider', { name: /Frequency/ });
  await frequency.focus();
  await frequency.press('ArrowRight');
  await expect(explorer.getByRole('img')).toHaveAccessibleName('Sine wave: 4 Hz, amplitude 0.65');
  const amplitude = explorer.getByRole('slider', { name: /Amplitude/ });
  await amplitude.focus();
  await amplitude.press('Home');
  await expect(explorer.getByRole('img')).toHaveAccessibleName('Sine wave: 4 Hz, amplitude 0.00');
  const path = await explorer.locator('path').getAttribute('d');
  expect(path!.split(' ').every((point) => point.endsWith(',100.00'))).toBe(true);
  await explorer.getByRole('button', { name: 'Reset' }).click();
  await expect(explorer.getByRole('img')).toHaveAccessibleName('Sine wave: 3 Hz, amplitude 0.65');
  await page.setViewportSize({ width: 390, height: 844 });
  const main = page.getByRole('main');
  expect(await main.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
});
