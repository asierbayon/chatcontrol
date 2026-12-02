import { test, expect } from '@playwright/test';
const upload = async page => page.locator('#mailbox').setInputFiles('tests/fixtures/mixed.mbox');
async function report(page) {
  await upload(page); await page.locator('#analyze').click();
  await expect(page.locator('#results')).toBeVisible();
}
test('import is local, matches fixture, has no persistence or logged mailbox data, and clears', async ({ page, context }) => {
  const consoleOutput = [], errors = [], requests = [];
  page.on('console', message => consoleOutput.push(message.text()));
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  page.on('request', request => { if (/^https?:/.test(request.url())) requests.push(request.url()); });
  await report(page);
  await expect(page.locator('#message-count')).toHaveText('6');
  await expect(page.locator('#exposed-percent')).toHaveText('66.7%');
  await expect(page.locator('#unknown-count')).toHaveText('2');
  await expect(page.locator('#contact-count')).toContainText('9');
  await expect(page.locator('#contact-rows')).not.toContainText('bob@gmail.com');
  await page.locator('#show-addresses').check();
  await expect(page.locator('#contact-rows')).toContainText('bob@gmail.com');
  expect(await page.locator('#results a[href]').count()).toBe(0);
  expect(requests).toEqual([]); expect(errors).toEqual([]);
  expect(consoleOutput.join('\n')).not.toMatch(/alice|bob@gmail|mixed\.mbox|BODYTOKEN/);
  const storage = await page.evaluate(async () => ({ local: localStorage.length, session: sessionStorage.length, databases: await indexedDB.databases(), caches: await caches.keys(), workers: await navigator.serviceWorker.getRegistrations() }));
  expect(storage).toEqual({ local: 0, session: 0, databases: [], caches: [], workers: [] });
  expect(await context.cookies()).toEqual([]);
  await page.locator('#clear').click();
  await expect(page.locator('#results')).toBeHidden();
  await expect(page.locator('#owners')).toHaveValue('');
  await expect(page.locator('#analyze')).toBeDisabled();
  expect(await page.locator('body').textContent()).not.toMatch(/alice@example|bob@gmail|mixed\.mbox/);
});
test('offline import, owner aliases, sample transition, error and replacement flows', async ({ page, context }) => {
  await page.goto('/'); await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.locator('#demo').click(); await expect(page.locator('#results')).toBeVisible();
  await expect(page.locator('#owners')).toHaveValue('you@proton.me');
  await upload(page); await expect(page.locator('#owners')).toHaveValue('');
  await page.locator('#owners').fill('alice@example.org, cara@proton.me');
  await page.locator('#analyze').click(); await expect(page.locator('#results')).toBeVisible();
  await expect(page.locator('#contact-count')).toContainText('8');
  await page.locator('#owners').fill('not an address');
  await expect(page.locator('#results')).toBeHidden();
  await page.locator('#analyze').click(); await expect(page.locator('#error')).toContainText('valid email');
  await page.locator('#mailbox').setInputFiles({ name: 'bad.mbox', mimeType: 'text/plain', buffer: Buffer.from('not a mailbox') });
  await page.locator('#owners').fill(''); await page.locator('#analyze').click();
  await expect(page.locator('#error')).toContainText('No mbox messages');
  await upload(page); await page.locator('#analyze').click();
  await expect(page.locator('#results')).toBeVisible();
});
test('clear cancels in-flight work and does not resurrect results', async ({ page }) => {
  await page.goto('/');
  await page.locator('#mailbox').setInputFiles({ name: 'large.mbox', mimeType: 'application/mbox', buffer: Buffer.from('From a Tue Nov 24 10:00:00 2026\nFrom: me@proton.me\nTo: friend@gmail.com\n\n' + 'body'.repeat(5_000_000)) });
  await page.evaluate(() => { document.getElementById('analyze').click(); document.getElementById('clear').click(); });
  await expect(page.locator('#status')).toContainText('Session cleared');
  await page.waitForTimeout(400);
  await expect(page.locator('#results')).toBeHidden();
  await expect(page.locator('#analyze')).toBeDisabled();
});
test('pagehide and reload clear sensitive state; mobile layout fits', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/'); await report(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#owners').fill('private@example.com');
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })));
  await expect(page.locator('#owners')).toHaveValue('');
  await expect(page.locator('#results')).toBeHidden();
  await report(page); await page.reload();
  await expect(page.locator('#results')).toBeHidden();
  await expect(page.locator('#owners')).toHaveValue('');
});
test('page and blob worker both block outbound fetch using CSP', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async () => {
    const target = new URL('./styles.css', location.href).href;
    let pageBlocked = false;
    try { await fetch(target); } catch { pageBlocked = true; }
    const blob = new Blob([`fetch(${JSON.stringify(target)}).then(() => postMessage(false)).catch(() => postMessage(true));`], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob), worker = new Worker(url);
    const workerBlocked = await new Promise(resolve => { worker.onmessage = ({ data }) => resolve(data); worker.onerror = () => resolve(false); });
    worker.terminate(); URL.revokeObjectURL(url);
    return { pageBlocked, workerBlocked };
  });
  expect(result).toEqual({ pageBlocked: true, workerBlocked: true });
});
