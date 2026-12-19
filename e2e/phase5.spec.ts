import { expect, test } from '@playwright/test';

test.describe('Chorona Phase 5 Library, Collab, Multi-Format Export, i18n & Accessibility', () => {
  test('manages Project Library + .zip, Yjs Collab + Comments, i18n, Tour, and Export Queue with zero errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => {
      errors.push(`pageerror: ${err.message}`);
    });

    await page.goto('/');
    await expect(page.getByTestId('preview-canvas')).toBeVisible();

    // 1. i18n Language Switching (EN -> ES -> JA -> EN)
    await page.getByTestId('locale-select').selectOption('es');
    await expect(page.getByTestId('open-projects-btn')).toContainText('Proyectos');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');

    await page.getByTestId('locale-select').selectOption('ja');
    await expect(page.getByTestId('open-projects-btn')).toContainText('プロジェクト');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ja');

    await page.getByTestId('locale-select').selectOption('en');
    await expect(page.getByTestId('open-projects-btn')).toContainText('Projects');

    // 2. Onboarding Tour
    await page.getByTestId('open-tour-btn').click();
    await expect(page.getByTestId('onboarding-tour-modal')).toBeVisible();
    for (let i = 0; i < 3; i++) {
      await page.getByTestId('tour-next-btn').click();
    }
    await expect(page.getByTestId('onboarding-tour-modal')).toBeHidden();

    // 3. Project Library (Folders, Save, Duplicate, ZIP Export)
    await page.getByTestId('open-projects-btn').click();
    await expect(page.getByTestId('project-library-modal')).toBeVisible();
    await page.getByTestId('new-folder-input').fill('Campaigns');
    await page.getByTestId('create-folder-btn').click();
    await page.getByTestId('save-project-library-btn').click();
    await expect(page.getByTestId('library-status-msg')).toContainText('Saved');
    await page.getByTestId('export-zip-bundle-btn').click();
    await expect(page.getByTestId('library-status-msg')).toContainText('.chorona.zip');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('project-library-modal')).toBeHidden();

    // 4. Real-Time Collaboration (Yjs Room + Timecoded Comment)
    await page.getByTestId('open-collab-btn').click();
    await expect(page.getByTestId('collab-modal')).toBeVisible();
    await page.getByTestId('collab-room-input').fill('phase5-e2e-room');
    await page.getByTestId('join-collab-room-btn').click();
    await page.getByTestId('collab-comment-input').fill('Great intro beat!');
    await page.getByTestId('add-collab-comment-btn').click();
    await expect(page.getByTestId('collab-modal')).toContainText('Great intro beat!');
    await page.keyboard.press('Escape');

    // 5. Multi-Format Export & Background Export Queue (PNG Snapshot + WAV Queue)
    await page.getByTestId('open-export-btn').click();
    await page.getByTestId('export-preset-png-frame').click();
    await page.getByTestId('start-export-btn').click();
    await expect(page.getByTestId('export-complete-banner')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('export-complete-banner')).toContainText('.png');

    await page.getByTestId('export-preset-audio-wav').click();
    await page.getByTestId('enqueue-export-btn').click();
    await expect(page.getByTestId('export-queue-list')).toContainText('Ready', { timeout: 15_000 });

    expect(errors).toEqual([]);
  });
});
