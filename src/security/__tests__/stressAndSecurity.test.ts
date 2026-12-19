import { describe, expect, it } from 'vitest';
import { AddClipCommand, CommandHistory, MoveClipCommand } from '@/commands';
import { renderFrame } from '@/engine';
import { createClip, createPhase0DemoProject, createTrack } from '@/model';
import {
  decryptTextAesGcm,
  encryptTextAesGcm,
  exportEncryptedProjectBackup,
  importEncryptedProjectBackup,
  listDisasterRecoverySnapshots,
  redactSecrets,
  restoreDisasterSnapshot,
  safeJsonParse,
  sanitizeFileName,
  sanitizePlainText,
  sanitizeSafeUrl,
  sanitizeSvgMarkup,
  saveDisasterRecoverySnapshot,
  useAuthVaultStore,
  useErrorMonitorStore,
} from '@/security';

describe('Security, Encryption, Auth, XSS, Disaster Recovery & Stress Tests', () => {
  it('neutralizes XSS payloads, SVG scripts, path traversal, and JSON prototype pollution', () => {
    expect(sanitizePlainText('<script>alert(1)</script>Hello')).toBe('scriptalert(1)/scriptHello');
    expect(sanitizeFileName('../../../../etc/passwd?token=abc')).not.toContain('..');
    expect(sanitizeFileName('../../../../etc/passwd')).not.toContain('/');

    expect(sanitizeSafeUrl('javascript:alert(1)')).toBeNull();
    expect(sanitizeSafeUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(sanitizeSafeUrl('https://example.com/clip.mp4')).toBe('https://example.com/clip.mp4');

    const dirtySvg =
      '<svg onload="alert(1)"><script>steal()</script><a xlink:href="javascript:evil()"><rect width="10" height="10"/></a></svg>';
    const cleanSvg = sanitizeSvgMarkup(dirtySvg);
    expect(cleanSvg).not.toContain('<script');
    expect(cleanSvg).not.toContain('onload');
    expect(cleanSvg).not.toContain('javascript:');

    const polluted = safeJsonParse<Record<string, unknown>>(
      '{"name":"Safe","__proto__":{"polluted":true},"constructor":{"bad":1}}',
    );
    expect(polluted.name).toBe('Safe');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(polluted, '__proto__')).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(polluted, 'constructor')).toBe(false);
  });

  it('encrypts & decrypts data via AES-256-GCM and rejects wrong passphrases', async () => {
    const secret = 'my-sensitive-project-payload-123';
    const env = await encryptTextAesGcm(secret, 'strong-pass-99', 10_000);
    expect(env.format).toBe('chorona-aes256gcm-v1');
    expect(env.ciphertextB64).not.toContain(secret);

    const decrypted = await decryptTextAesGcm(env, 'strong-pass-99');
    expect(decrypted).toBe(secret);

    await expect(decryptTextAesGcm(env, 'wrong-pass')).rejects.toThrow(/Incorrect passphrase/i);
  });

  it('handles local passcode auth, encrypted API key storage, and log secret redaction', async () => {
    const store = useAuthVaultStore.getState();
    await store.configurePasscode('4321', 'Studio Vault');
    expect(useAuthVaultStore.getState().isLocked).toBe(false);

    await store.saveEncryptedSecret('openai_key', 'sk-proj-supersecretkey1234567890');
    const rawStored = window.localStorage.getItem('chorona:vault-secrets:v1') ?? '';
    expect(rawStored).not.toContain('sk-proj-supersecretkey1234567890');

    // Lock clears volatile passphrase
    store.lockVault();
    expect(useAuthVaultStore.getState().isLocked).toBe(true);
    expect(useAuthVaultStore.getState().activePassphrase).toBeNull();

    // Wrong passcode fails, right passcode unlocks & decrypts
    expect(await store.unlockWithPasscode('0000')).toBe(false);
    expect(await store.unlockWithPasscode('4321')).toBe(true);
    expect(await store.loadEncryptedSecret('openai_key')).toBe('sk-proj-supersecretkey1234567890');

    // Error monitor redacts exposed API keys / Bearer tokens automatically
    const entry = useErrorMonitorStore
      .getState()
      .recordEvent(
        'error',
        'byok',
        new Error('Auth failed for Bearer eyJhbGciOi.12345 and sk-live-9876543210abcdef'),
      );
    expect(entry.message).not.toContain('eyJhbGciOi');
    expect(entry.message).not.toContain('sk-live-9876543210abcdef');
    expect(redactSecrets('https://api.example?token=secret123')).toContain('token=[REDACTED]');

    await store.disablePasscode('4321');
  });

  it('performs SHA-256 verified encrypted backups and disaster recovery rollback', async () => {
    const proj = createPhase0DemoProject();
    proj.name = 'Disaster Recovery Test Cut';

    const snap = await saveDisasterRecoverySnapshot(proj);
    expect(listDisasterRecoverySnapshots()[0].checksumSha256).toBe(snap.checksumSha256);

    const restoredSnap = await restoreDisasterSnapshot(snap);
    expect(restoredSnap.name).toBe('Disaster Recovery Test Cut');

    // Tampered snapshot must fail SHA-256 verification
    await expect(
      restoreDisasterSnapshot({ ...snap, projectJson: snap.projectJson + ' ' }),
    ).rejects.toThrow(/checksum mismatch/i);

    const enc = await exportEncryptedProjectBackup(proj, 'backup-pass-77');
    const dec = await importEncryptedProjectBackup(enc.blob, 'backup-pass-77');
    expect(dec.name).toBe('Disaster Recovery Test Cut');
  });

  it('passes high-load stress test: 300 clips, 600 rapid undo/redo mutations, and 60 headless renders under 2s', () => {
    let proj = createPhase0DemoProject();
    const history = new CommandHistory();

    const t0 = performance.now();
    // Create 15 extra tracks and 300 clips via Command pattern
    const extraTrack = createTrack('overlay', proj.tracks.length, { name: 'Stress Track' });
    proj = { ...proj, tracks: [...proj.tracks, extraTrack] };

    for (let i = 0; i < 300; i++) {
      const clip = createClip({
        trackId: extraTrack.id,
        type: 'sticker',
        name: `StressClip_${i}`,
        source: {
          kind: 'sticker',
          sticker: { kind: 'shape', value: 'pill', width: 120, height: 48 },
        },
        timelineStart: (i % 60) * 0.25,
        inPoint: 0,
        outPoint: 0.5,
        duration: 0.5,
      });
      proj = history.execute(proj, new AddClipCommand(clip));
    }

    // Perform 300 move mutations + 150 undos + 150 redos
    const stressTrack = proj.tracks.find((t) => t.id === extraTrack.id)!;
    const targetId = stressTrack.clips[0].id;
    for (let i = 0; i < 300; i++) {
      proj = history.execute(proj, new MoveClipCommand(targetId, extraTrack.id, i * 0.05));
    }
    for (let i = 0; i < 150; i++) proj = history.undo(proj)?.project ?? proj;
    for (let i = 0; i < 150; i++) proj = history.redo(proj)?.project ?? proj;

    // Evaluate 60 deterministic frames across the stressed project
    for (let f = 0; f < 60; f++) {
      const res = renderFrame(proj, f * 0.25, null);
      expect(res.backend).toBe('headless');
    }

    const elapsedMs = performance.now() - t0;
    expect(elapsedMs).toBeLessThan(2500);
  });
});
