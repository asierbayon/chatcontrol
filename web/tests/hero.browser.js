import { test, expect } from '@playwright/test';

const pixels = page => page.locator('#mail-sculpture').evaluate(canvas => canvas.toDataURL());

test('illustration respects reduced motion and can be played and paused', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const play = page.getByRole('button', { name: 'Play animation' });
  await expect(play).toBeVisible();
  // Let resize/intersection observers settle before comparing rendered frames.
  await page.waitForTimeout(150);
  const still = await pixels(page);
  await page.waitForTimeout(200);
  expect(await pixels(page)).toBe(still);
  await play.click();
  await expect.poll(() => pixels(page)).not.toBe(still);
  await page.getByRole('button', { name: 'Pause animation' }).click();
  const paused = await pixels(page);
  await page.waitForTimeout(200);
  expect(await pixels(page)).toBe(paused);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(play).toBeVisible();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await expect(play).toBeVisible();
});

test('a browser blocking canvas does not disable mailbox analysis', async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.getContext = () => { throw new Error('Canvas blocked'); };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Try a sample' }).click();
  await expect(page.locator('#results')).toBeVisible();
  await page.getByRole('button', { name: 'Clear everything' }).click();
  await expect(page.locator('#results')).toBeHidden();
});
