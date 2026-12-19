import { expect, test } from '@playwright/test';

test.describe('Chorona Phase 0 Verification', () => {
  test('renders deterministic preview frame and handles Undo/Redo commands without console errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');

    await expect(page.getByText('Chorona', { exact: true })).toBeVisible();
    await expect(page.getByTestId('schema-status')).toContainText('Schema Valid');

    // Verify preview canvas exists and renders non-blank pixels via WebGL2 or Canvas2D
    const canvas = page.getByTestId('preview-canvas');
    await expect(canvas).toBeVisible();

    const pixelCheck = await page.evaluate(() => {
      const el = document.querySelector('[data-testid="preview-canvas"]') as HTMLCanvasElement | null;
      if (!el) return { width: 0, height: 0, nonZeroChannels: 0 };

      const scratch = document.createElement('canvas');
      scratch.width = 64;
      scratch.height = 36;
      const ctx = scratch.getContext('2d');
      if (!ctx) return { width: el.width, height: el.height, nonZeroChannels: 0 };
      ctx.drawImage(el, 0, 0, scratch.width, scratch.height);
      const data = ctx.getImageData(0, 0, scratch.width, scratch.height).data;
      let nonZeroChannels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] + data[i + 1] + data[i + 2] > 20) {
          nonZeroChannels += 1;
        }
      }
      return { width: el.width, height: el.height, nonZeroChannels };
    });

    expect(pixelCheck.width).toBe(1280);
    expect(pixelCheck.height).toBe(720);
    expect(pixelCheck.nonZeroChannels).toBeGreaterThan(100);

    // Verify scrubber updates timecode deterministically
    const scrubber = page.getByTestId('timeline-scrubber');
    await scrubber.fill('4');
    await expect(page.getByTestId('timecode-display')).toHaveText('00:04.00');

    // Verify Command pattern Undo / Redo through UI
    const timeline = page.getByTestId('timeline-panel');
    await page.getByTestId('add-text-clip-btn').click();
    await expect(timeline.getByText('Title #3')).toBeVisible();

    await page.getByTestId('undo-btn').click();
    await expect(timeline.getByText('Title #3')).toBeHidden();

    await page.getByTestId('redo-btn').click();
    await expect(timeline.getByText('Title #3')).toBeVisible();

    expect(errors).toEqual([]);
  });
});
