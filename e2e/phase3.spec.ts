import { expect, test } from '@playwright/test';

const SAMPLE_SRT_CONTENT = `1
00:00:00,200 --> 00:00:02,400
Chorona Phase Three Live!

2
00:00:02,600 --> 00:00:05,000
Beats, Captions, Voice & AI
`;

test.describe('Chorona Phase 3 Audio Suite & On-Device AI Verification', () => {
  test('synthesizes CC0 beat loop, detects beats in Worker, normalizes EBU R128, imports SRT captions, generates TTS, and runs Auto Reframe with zero errors', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');

    // 1. Open Audio Suite tab, add CC0 Neon Pulse 120 BPM loop, detect beats in Web Worker
    await page.getByTestId('lib-tab-audio').click();
    await expect(page.getByTestId('audio-suite-panel')).toBeVisible();
    await page.getByTestId('add-cc0-sfx-pulse-120').click();
    await expect(page.getByTestId('audio-suite-status')).toContainText('Neon Pulse Loop', {
      timeout: 8000,
    });

    await page.getByTestId('detect-beats-btn').click();
    await expect(page.getByTestId('add-beat-markers-btn')).toBeVisible({ timeout: 8000 });
    await page.getByTestId('add-beat-markers-btn').click();
    await page.getByTestId('cut-to-beat-btn').click();

    // 2. Exercise Inspector Audio DSP: EBU R128 normalization, Noise Reduction, Robot Voice Changer
    await page.getByTestId('normalize-lufs-14').click();
    await page.getByTestId('audio-denoise-toggle').check();
    await page.getByTestId('voice-preset-robot').click();

    // 3. Open AI & Captions tab -> Import SRT file -> verify transcript cues appear
    await page.getByTestId('lib-tab-ai').click();
    await expect(page.getByTestId('ai-captions-panel')).toBeVisible();
    await page.getByTestId('subtitle-file-input').setInputFiles({
      name: 'demo.srt',
      mimeType: 'text/plain',
      buffer: Buffer.from(SAMPLE_SRT_CONTENT, 'utf8'),
    });
    await expect(page.getByTestId('ai-status-banner')).toContainText('Imported 2 captions');

    // 4. Generate local TTS voiceover + synced caption
    await page.getByTestId('ai-subtab-tts').click();
    await page.getByTestId('generate-tts-btn').click();
    await expect(page.getByTestId('ai-status-banner')).toContainText('TTS voiceover', {
      timeout: 8000,
    });

    // 5. Select a visual clip and run Auto Reframe to 9:16
    await page.getByTestId('timeline-clip-clp_compound_instance').click();
    await page.getByTestId('ai-subtab-vision').click();
    await page.getByTestId('run-auto-reframe-btn').click();
    await expect(page.getByTestId('ai-status-banner')).toContainText('Reframed to 9:16', {
      timeout: 8000,
    });

    expect(errors).toEqual([]);
  });
});
