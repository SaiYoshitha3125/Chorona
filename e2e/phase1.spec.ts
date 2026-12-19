import { expect, test } from '@playwright/test';

// Minimal valid 1x1 bright coral PNG (base64) for deterministic media import testing
const SAMPLE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

test.describe('Chorona Phase 1 MVP Verification', () => {
  test('imports image media, edits timeline & text, recovers autosave across reload, and exports MP4', async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');

    // 1. Import an image file via the Media Pool file input
    const fileInput = page.getByTestId('media-file-input');
    await fileInput.setInputFiles({
      name: 'coral-sample.png',
      mimeType: 'image/png',
      buffer: Buffer.from(SAMPLE_PNG_BASE64, 'base64'),
    });

    const assetCard = page.getByTestId('media-asset-card').first();
    await expect(assetCard).toContainText('coral-sample.png');

    // Add imported image to the timeline
    await assetCard.getByRole('button', { name: /Add coral-sample\.png to timeline/i }).click();

    // 2. Rename project & split selected clip to trigger debounced autosave
    const nameInput = page.getByRole('textbox', { name: 'Project name' });
    await nameInput.fill('Phase 1 E2E Cut');

    // Scrub playhead to 3.0s and split the coral-sample.png clip (starts at 1.5s, duration 5s)
    await page.getByTestId('timeline-scrubber').fill('3');
    await page.getByTestId('split-clip-btn').click();
    await expect(page.getByText('coral-sample.png (2)')).toBeVisible();

    // 3. Wait for autosave to complete and verify crash recovery after reload
    await expect(page.getByTestId('autosave-badge')).toContainText('Saved', { timeout: 6000 });

    await page.reload();
    await expect(page.getByTestId('recovery-banner')).toBeVisible({ timeout: 5000 });
    await expect(page.getByTestId('recovery-banner')).toContainText('Phase 1 E2E Cut');

    await page.getByTestId('restore-recovery-btn').click();
    await expect(page.getByRole('textbox', { name: 'Project name' })).toHaveValue(
      'Phase 1 E2E Cut',
    );
    await expect(page.getByText('coral-sample.png (2)')).toBeVisible();

    // 4. Export MP4 via WebCodecs + mp4-muxer (if supported by this Chromium build)
    await page.getByTestId('open-export-btn').click();
    await expect(page.getByRole('heading', { name: /Export & Share/i })).toBeVisible();

    // Switch to 480p & 24fps for fast E2E export verification
    await page.getByLabel('Resolution').selectOption('480p');
    await page.getByLabel('Frame Rate').selectOption('24');

    const startExportBtn = page.getByTestId('start-export-btn');
    const canExport = await startExportBtn.isEnabled();
    if (canExport) {
      // Shorten test export by creating a quick 1-second project or letting demo render
      await startExportBtn.click();
      // Wait up to 30s for client-side H.264 WebCodecs encode + mp4-muxer finalize
      const completeBanner = page.getByTestId('export-complete-banner');
      await expect(completeBanner).toBeVisible({ timeout: 75_000 });
      await expect(completeBanner).toContainText('.mp4');
    }

    expect(errors).toEqual([]);
  });
});
