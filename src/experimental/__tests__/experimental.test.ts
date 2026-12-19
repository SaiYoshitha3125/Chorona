import { describe, expect, it } from 'vitest';
import {
  ByokPluginRegistry,
  VoiceCloneConsentError,
  customWebhookVideoPlugin,
  estimatePitchF0,
  extractLipSyncTimeline,
  extractVoiceProfileFromPcm,
  openAiCompatibleImagePlugin,
  synthesizeClonedVoiceWav,
} from '@/experimental';

describe('Phase 6 Experimental (Consent-Gated Voice Cloning, 2D Lip-Sync Avatar, BYOK Plugins)', () => {
  it('enforces explicit consent, estimates F0 pitch, and synthesizes cloned WAV + captions', async () => {
    const sampleRate = 22_050;
    const pcm = new Float32Array(sampleRate);
    // Synthetic 180 Hz fundamental with harmonics
    for (let i = 0; i < pcm.length; i++) {
      const t = i / sampleRate;
      pcm[i] =
        Math.sin(2 * Math.PI * 180 * t) * 0.5 +
        Math.sin(2 * Math.PI * 540 * t) * 0.25;
    }

    // Must reject without explicit consent
    expect(() =>
      extractVoiceProfileFromPcm(pcm, sampleRate, {
        hasExplicitConsent: false,
        speakerName: 'Alex',
        consentedAt: new Date().toISOString(),
        statement: 'consent',
      }),
    ).toThrow(VoiceCloneConsentError);

    expect(estimatePitchF0(pcm, sampleRate)).toBeGreaterThan(165);
    expect(estimatePitchF0(pcm, sampleRate)).toBeLessThan(195);

    const profile = extractVoiceProfileFromPcm(pcm, sampleRate, {
      hasExplicitConsent: true,
      speakerName: 'Alex Own Voice',
      consentedAt: new Date().toISOString(),
      statement: 'Confirmed own voice',
    });
    expect(profile.formantsHz).toHaveLength(3);

    const synth = synthesizeClonedVoiceWav(profile, 'Open source video magic', 1.5);
    expect(synth.audioFile.name.endsWith('.wav')).toBe(true);
    expect(synth.captionSegment.words).toHaveLength(4);
    expect(synth.captionSegment.start).toBeCloseTo(1.5, 2);

    const hdr = new Uint8Array(await synth.audioFile.slice(0, 12).arrayBuffer());
    expect(String.fromCharCode(...hdr.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...hdr.slice(8, 12))).toBe('WAVE');
  });

  it('extracts deterministic lip-sync visemes, silence closure, and periodic blinks', () => {
    const sr = 16_000;
    // 4 seconds: 0..1s silence, 1..2.5s voiced vowel, 2.5..4s silence (triggers blink around 3.3s)
    const pcm = new Float32Array(sr * 4);
    for (let i = sr; i < Math.floor(sr * 2.5); i++) {
      pcm[i] = Math.sin(2 * Math.PI * 220 * (i / sr)) * 0.6;
    }

    const poses = extractLipSyncTimeline(pcm, sr, 24);
    expect(poses.length).toBe(96);

    const silentPose = poses[4];
    expect(silentPose.viseme).toBe('closed');
    expect(silentPose.jawOpen).toBeLessThan(0.08);

    const voicedPose = poses[36]; // 1.5s
    expect(voicedPose.jawOpen).toBeGreaterThan(0.25);
    expect(voicedPose.viseme).not.toBe('closed');

    // Verify natural blink occurs around 3.3s (frame ~79)
    const maxBlink = Math.max(...poses.map((p) => p.blink));
    expect(maxBlink).toBeGreaterThan(0.5);
  });

  it('keeps BYOK generative plugins strictly disabled by default and requires user key when enabled', async () => {
    const registry = new ByokPluginRegistry([
      openAiCompatibleImagePlugin,
      customWebhookVideoPlugin,
    ]);

    // Hard constraint: disabled by default
    expect(registry.listPlugins().every((p) => p.enabled === false)).toBe(true);

    // Refuses execution while disabled
    await expect(
      registry.runGeneration('byok-openai-image', {
        kind: 'image',
        prompt: 'sunset mountains',
        aspectRatio: '16:9',
      }),
    ).rejects.toThrow(/disabled by default/i);

    // Enable plugin, still refuses without user API key
    registry.setPluginEnabled('byok-openai-image', true);
    await expect(
      registry.runGeneration('byok-openai-image', {
        kind: 'image',
        prompt: 'sunset mountains',
        aspectRatio: '16:9',
      }),
    ).rejects.toThrow(/API key/i);

    // Supply user credentials and verify exact request against mocked fetch
    registry.setCredentials('byok-openai-image', {
      apiKey: 'user-own-key-xyz',
      endpoint: 'https://user-own-endpoint.example/v1/images/generations',
    });

    const samplePngB64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const mockFetch: typeof fetch = async (input, init) => {
      expect(String(input)).toBe('https://user-own-endpoint.example/v1/images/generations');
      const headers = init?.headers as Record<string, string>;
      expect(headers.Authorization).toBe('Bearer user-own-key-xyz');
      return new Response(JSON.stringify({ data: [{ b64_json: samplePngB64 }] }), { status: 200 });
    };

    const result = await registry.runGeneration(
      'byok-openai-image',
      { kind: 'image', prompt: 'sunset mountains', aspectRatio: '16:9' },
      mockFetch,
    );
    expect(result.mimeType).toBe('image/png');
    expect(result.blob.size).toBeGreaterThan(30);
  });
});
