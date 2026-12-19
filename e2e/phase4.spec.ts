import { expect, test } from '@playwright/test';

test.describe('Chorona Phase 4 Pro Vision, Script-to-Video & Design Mode Verification', () => {
  test('opens Konva Design Mode, sends thumbnail to Media Pool, runs Smart Search, Stabilization, Motion Track, Script-to-Video, and Translate & Dub with zero errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');

    // 1. Open Design Mode (Konva + jsPDF), add a text layer, send thumbnail PNG to Media Pool
    await page.getByTestId('open-design-btn').click();
    await expect(page.getByTestId('design-mode-modal')).toBeVisible();
    await expect(page.locator('[data-testid="design-konva-stage"] canvas').first()).toBeVisible({
      timeout: 8000,
    });
    await page.getByTestId('design-add-text').click();
    await page.getByTestId('design-send-to-video').click();
    await expect(page.getByTestId('design-status')).toContainText('Sent design PNG');
    await page.getByRole('button', { name: 'Close Design Mode' }).click();

    // 2. Verify thumbnail arrived in Media Pool & Smart Search filters it
    await expect(page.getByTestId('media-asset-card').first()).toContainText('design-yt-thumb.png');
    await page.getByTestId('smart-search-input').fill('design thumb');
    await expect(page.getByTestId('media-asset-card')).toHaveCount(1);
    await page.getByTestId('smart-search-input').fill('');

    // 3. Open AI & Cap -> Vision: Stabilize, Motion Track & Attach, Auto Enhance
    await page.getByTestId('lib-tab-ai').click();
    await page.getByTestId('ai-subtab-vision').click();
    await page.getByTestId('stabilize-clip-btn').click();
    await expect(page.getByTestId('ai-status-banner')).toContainText('Stabilized');

    await page.getByTestId('motion-track-btn').click();
    await expect(page.getByTestId('ai-status-banner')).toContainText('Attached overlay');

    await page.getByTestId('auto-enhance-btn').click();
    await expect(page.getByTestId('ai-status-banner')).toContainText('Auto Enhance');

    // 4. Script to Video -> builds multi-scene 9:16 project with TTS, captions & CC0 music
    await page.getByTestId('ai-subtab-script').click();
    await page.getByTestId('generate-script-video-btn').click();
    await expect(page.getByTestId('ai-status-banner')).toContainText('Script Cut (3 Scenes)', {
      timeout: 12_000,
    });

    // 5. Translate & Dub generated captions
    await page.getByTestId('ai-subtab-captions').click();
    await page.getByTestId('translate-dub-btn').click();
    await expect(page.getByTestId('ai-status-banner')).toContainText('[ES]', { timeout: 10_000 });

    expect(errors).toEqual([]);
  });
});
