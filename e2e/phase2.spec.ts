import { expect, test } from '@playwright/test';

test.describe('Chorona Phase 2 Creative Suite Verification', () => {
  test('applies GLSL effects, filters, transitions, keyframes, speed curves, chroma key, masks, Lottie stickers, and Template Remake with zero console errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');

    // 1. Apply GLSL effect from 105-effect library
    await page.getByTestId('lib-tab-effects').click();
    await expect(page.getByText('GLSL Effects (105)')).toBeVisible();
    await page.getByTestId('apply-fx-fx-glitch-classic').click();

    // 2. Apply Cinematic Filter from 44-filter library
    await page.getByTestId('lib-tab-filters').click();
    await expect(page.getByText('Cinematic Filters (44)')).toBeVisible();
    await page.getByTestId('apply-flt-flt-teal-orange').click();

    // 3. Apply GPU Transition from 32-transition library
    await page.getByTestId('lib-tab-transitions').click();
    await expect(page.getByText('Transitions (32)')).toBeVisible();
    await page.getByTestId('apply-trn-wipe-clock').click();

    // 4. Exercise Keyframes & Bezier Curve Editor
    await page.getByTestId('inspector-subtab-keyframes').click();
    await page.getByTestId('add-keyframe-btn').click();
    await expect(page.getByTestId('bezier-curve-editor')).toBeVisible();

    // 5. Exercise Speed Curves (Hero preset)
    await page.getByTestId('inspector-subtab-speed').click();
    await expect(page.getByTestId('speed-curve-editor')).toBeVisible();
    await page.getByRole('button', { name: 'Hero', exact: true }).click();

    // 6. Exercise Chroma Key + Heart & Bezier Masks
    await page.getByTestId('inspector-subtab-keymask').click();
    await page.getByTestId('chroma-key-toggle').check();
    await page.getByTestId('mask-shape-heart').click();
    await page.getByTestId('mask-shape-bezier').click();

    // 7. Add Lottie sticker & verify preview renders cleanly
    await page.getByTestId('lib-tab-stickers').click();
    await page.getByTestId('add-sticker-stk-lottie-pulse').click();

    // 8. Open Templates (24) & Remake a template with custom headline
    await page.getByTestId('lib-tab-templates').click();
    await expect(page.getByText('Templates (24)')).toBeVisible();
    await page.getByTestId('remake-tpl-tpl-reel-kinetic').click();
    await expect(page.getByTestId('template-remake-panel')).toBeVisible();
    await page.getByTestId('remake-headline-input').fill('PHASE 2 VERIFIED');
    await page.getByTestId('confirm-remake-btn').click();

    // Verify remade 9:16 project loaded with custom headline and renders non-blank pixels
    const timeline = page.getByTestId('timeline-panel');
    await expect(timeline.getByText('PHASE 2 VERIFIED')).toBeVisible();

    const nonZeroPixels = await page.evaluate(() => {
      const canvas = document.querySelector(
        '[data-testid="preview-canvas"]',
      ) as HTMLCanvasElement | null;
      if (!canvas) return 0;
      const scratch = document.createElement('canvas');
      scratch.width = 48;
      scratch.height = 85;
      const ctx = scratch.getContext('2d');
      if (!ctx) return 0;
      ctx.drawImage(canvas, 0, 0, scratch.width, scratch.height);
      const data = ctx.getImageData(0, 0, scratch.width, scratch.height).data;
      let count = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] + data[i + 1] + data[i + 2] > 15) count += 1;
      }
      return count;
    });
    expect(nonZeroPixels).toBeGreaterThan(200);

    expect(errors).toEqual([]);
  });
});
