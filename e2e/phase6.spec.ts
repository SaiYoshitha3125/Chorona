import { expect, test } from '@playwright/test';

test.describe('Chorona Phase 6 Experimental Labs (Voice Cloning, 2D Lip-Sync Avatar, BYOK Plugins)', () => {
  test('enforces voice consent, synthesizes cloned voice, adds 2D lip-sync avatar, and verifies BYOK plugins disabled by default', async ({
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

    // Open Experimental Labs modal
    await page.getByTestId('open-labs-btn').click();
    await expect(page.getByTestId('experimental-labs-modal')).toBeVisible();

    // 1. Voice Cloning: strictly gated until consent + speaker name
    await expect(page.getByTestId('analyze-local-voice-btn')).toBeDisabled();
    await page.getByTestId('voice-consent-checkbox').check();
    await expect(page.getByTestId('analyze-local-voice-btn')).toBeDisabled();
    await page.getByTestId('voice-speaker-input').fill('Creator Own Voice');
    await expect(page.getByTestId('analyze-local-voice-btn')).toBeEnabled();

    await page.getByTestId('analyze-local-voice-btn').click();
    await expect(page.getByTestId('voice-profile-card')).toContainText('Creator Own Voice');
    await page.getByTestId('synthesize-cloned-voice-btn').click();
    await expect(page.getByTestId('labs-status-msg')).toContainText('cloned voice WAV');

    // 2. 2D Lip-Synced Avatar
    await page.getByTestId('labs-tab-avatar').click();
    await expect(page.getByTestId('avatar-preview-canvas')).toBeVisible();
    await page.getByTestId('avatar-play-toggle-btn').click();
    await page.getByTestId('add-avatar-timeline-btn').click();
    await expect(page.getByTestId('labs-status-msg')).toContainText('2D Lip-Synced Avatar');

    // 3. BYOK Generative Plugins: strictly disabled by default
    await page.getByTestId('labs-tab-byok').click();
    await expect(page.getByTestId('byok-enable-byok-openai-image')).not.toBeChecked();
    await expect(page.getByTestId('byok-enable-byok-custom-video-webhook')).not.toBeChecked();
    await expect(page.getByTestId('byok-generate-btn')).toBeDisabled();

    // Close modal & verify cloned clip + avatar clip are on timeline
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('timeline-panel')).toContainText('2D Lip-Sync Avatar');

    expect(errors).toEqual([]);
  });

  test('renders the sleek mobile portrait studio shell on Android phone viewport (412x915)', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
    });
    page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto('/');

    await expect(page.getByTestId('mobile-studio-shell')).toBeVisible();
    await expect(page.getByTestId('preview-canvas')).toBeVisible();
    await expect(page.getByTestId('mobile-bottom-dock')).toBeVisible();
    await expect(page.getByTestId('mobile-quick-add-btn')).toBeVisible();

    // Tap Effects on bottom dock -> opens slide-up sheet
    await page.getByTestId('mobile-tool-effects').click();
    await expect(page.getByText('105 GLSL Effects')).toBeVisible();
    await page.getByRole('button', { name: 'Done' }).click();

    // Open Security, Encryption & Disaster Recovery modal
    await page.getByTestId('open-security-btn').click();
    await expect(page.getByTestId('security-safety-modal')).toBeVisible();
    await page.getByTestId('security-tab-backup').click();
    await page.getByTestId('create-dr-snapshot-btn').click();
    await expect(page.getByTestId('security-status-msg')).toContainText('SHA-256');
    await page.keyboard.press('Escape');

    // Tap Edit -> switches to contextual clip dock with Split / Reverse / Mask
    await page.getByTestId('mobile-tool-edit').click();
    await expect(page.getByRole('button', { name: 'Split' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Reverse' })).toBeVisible();

    // Open Export from top-right cyan Export pill
    await page.getByTestId('open-export-btn').click();
    await expect(page.getByRole('heading', { name: /Export & Share/i })).toBeVisible();

    expect(errors).toEqual([]);
  });
});
