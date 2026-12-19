import { encodePcmToWavBlob } from '@/audio/dsp';

export interface StarterAudioItem {
  id: string;
  name: string;
  category: 'Music' | 'Transitions' | 'UI & Pop' | 'Impacts' | 'Ambience';
  durationSec: number;
  bpm?: number;
  description: string;
}

/**
 * 14 original CC0 starter music loops & sound effects synthesized deterministically
 * on-device into 16-bit WAV audio — 100% free, zero copyright risk, works offline.
 */
export const STARTER_AUDIO_LIBRARY: StarterAudioItem[] = [
  { id: 'sfx-pulse-120', name: 'Neon Pulse Loop (120 BPM)', category: 'Music', durationSec: 8, bpm: 120, description: 'Four-on-the-floor kick + synth bass groove.' },
  { id: 'sfx-lofi-chords', name: 'Warm Lo-Fi Keys (90 BPM)', category: 'Music', durationSec: 8, bpm: 90, description: 'Soft Rhodes-style minor 7th progression.' },
  { id: 'sfx-arp-drive', name: 'Synthwave Arp (128 BPM)', category: 'Music', durationSec: 8, bpm: 128, description: 'Energetic retro arpeggio beat for reels.' },
  { id: 'sfx-ambient-pad', name: 'Horizon Ambient Pad', category: 'Music', durationSec: 8, description: 'Lush evolving cinematic fifth drone.' },
  { id: 'sfx-whoosh-fast', name: 'Air Whoosh Fast', category: 'Transitions', durationSec: 1.0, description: 'Crisp filtered noise swipe for cuts.' },
  { id: 'sfx-riser-cinematic', name: 'Cinematic Riser', category: 'Transitions', durationSec: 2.5, description: 'Ascending harmonic tension swell.' },
  { id: 'sfx-glitch-zap', name: 'Digital Glitch Zap', category: 'Transitions', durationSec: 0.6, description: 'Frequency-modulated cyber transition.' },
  { id: 'sfx-impact-sub', name: 'Sub Bass Boom', category: 'Impacts', durationSec: 1.5, description: 'Deep pitching 808 cinematic hit.' },
  { id: 'sfx-impact-punch', name: 'Punchy Stinger', category: 'Impacts', durationSec: 0.8, description: 'Tight transient punch for title drops.' },
  { id: 'sfx-ui-pop', name: 'Bubble Pop', category: 'UI & Pop', durationSec: 0.35, description: 'Playful upward pitch pop for stickers.' },
  { id: 'sfx-ui-chime', name: 'Sparkle Chime', category: 'UI & Pop', durationSec: 1.2, description: 'Bright triad bell chime.' },
  { id: 'sfx-ui-shutter', name: 'Camera Click', category: 'UI & Pop', durationSec: 0.25, description: 'Crisp mechanical transient click.' },
  { id: 'sfx-amb-vinyl', name: 'Vinyl Warmth Crackle', category: 'Ambience', durationSec: 6.0, description: 'Gentle analog record dust texture.' },
  { id: 'sfx-amb-breeze', name: 'Soft Ocean Breeze', category: 'Ambience', durationSec: 6.0, description: 'Slowly modulated pink-like wave bed.' },
];

export const AUDIO_LIBRARY_CATEGORIES = Array.from(
  new Set(STARTER_AUDIO_LIBRARY.map((i) => i.category)),
);

/** Simple deterministic PRNG (Mulberry32) so synthesized audio is 100% reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministically synthesizes stereo PCM samples for any StarterAudioItem.
 */
export function synthesizeStarterAudioPcm(
  item: StarterAudioItem,
  sampleRate = 44_100,
): [Float32Array, Float32Array] {
  const totalSamples = Math.max(1, Math.round(item.durationSec * sampleRate));
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);
  const rand = mulberry32(item.id.split('').reduce((acc, c) => acc * 31 + c.charCodeAt(0), 7));

  let lpState = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const norm = t / item.durationSec;
    const edgeFade = Math.min(1, t / 0.015, (item.durationSec - t) / 0.03);
    let l = 0;
    let r = 0;

    if (item.id === 'sfx-pulse-120') {
      const beatSec = 0.5; // 120 BPM
      const beatPos = t % beatSec;
      const kickEnv = Math.exp(-beatPos * 16);
      const kickFreq = 52 + 120 * Math.exp(-beatPos * 28);
      const kick = Math.sin(2 * Math.PI * kickFreq * beatPos) * kickEnv * 0.72;
      const bassNotes = [110, 110, 130.81, 98];
      const note = bassNotes[Math.floor(t / 2) % bassNotes.length];
      const bass = Math.sin(2 * Math.PI * note * t) * (0.22 + 0.14 * Math.exp(-beatPos * 8));
      const hat = (rand() * 2 - 1) * Math.exp(-((t + 0.25) % 0.5) * 45) * 0.14;
      l = kick + bass + hat;
      r = kick + bass * 0.96 - hat * 0.8;
    } else if (item.id === 'sfx-lofi-chords') {
      const chords = [
        [220, 261.63, 329.63, 392],
        [174.61, 220, 261.63, 329.63],
        [196, 246.94, 293.66, 349.23],
        [164.81, 196, 246.94, 293.66],
      ];
      const chord = chords[Math.floor(t / 2) % chords.length];
      const env = Math.exp(-((t % 2) * 0.7));
      let sig = 0;
      for (const f of chord) {
        sig += Math.sin(2 * Math.PI * f * t + Math.sin(2 * Math.PI * 3.5 * t) * 0.08) * 0.16;
      }
      const snare = (rand() * 2 - 1) * Math.exp(-((t + 0.666) % 1.333) * 32) * 0.12;
      l = sig * env + snare;
      r = sig * env * 0.98 + snare * 0.85;
    } else if (item.id === 'sfx-arp-drive') {
      const step = Math.floor(t * 8.533); // 16th notes @ 128 BPM
      const arpFreqs = [220, 261.63, 329.63, 440, 329.63, 261.63, 392, 329.63];
      const f = arpFreqs[step % arpFreqs.length];
      const stepPos = (t * 8.533) % 1;
      const env = Math.exp(-stepPos * 6);
      const saw = 2 * ((f * t) % 1) - 1;
      const kick = Math.sin(2 * Math.PI * (55 + 90 * Math.exp(-((t % 0.46875) * 24))) * (t % 0.46875)) * Math.exp(-((t % 0.46875) * 14)) * 0.55;
      l = saw * env * 0.22 + kick;
      r = saw * env * 0.2 + kick;
    } else if (item.id === 'sfx-ambient-pad') {
      const swell = Math.sin(Math.PI * norm);
      const s1 = Math.sin(2 * Math.PI * 130.81 * t);
      const s2 = Math.sin(2 * Math.PI * 196.0 * t + 0.4);
      const s3 = Math.sin(2 * Math.PI * 261.63 * t * (1 + 0.002 * Math.sin(t * 0.9)));
      l = (s1 * 0.3 + s2 * 0.25 + s3 * 0.18) * swell;
      r = (s1 * 0.28 + s2 * 0.27 + Math.sin(2 * Math.PI * 329.63 * t) * 0.15) * swell;
    } else if (item.id === 'sfx-whoosh-fast') {
      const env = Math.sin(Math.PI * norm);
      const noise = rand() * 2 - 1;
      const cutoff = 0.04 + 0.35 * env;
      lpState += cutoff * (noise - lpState);
      l = lpState * env * 0.9;
      r = lpState * env * 0.85;
    } else if (item.id === 'sfx-riser-cinematic') {
      const env = norm * norm;
      const f = 90 + norm * norm * 620;
      const tone = Math.sin(2 * Math.PI * f * t) * 0.4 + ((rand() * 2 - 1) * 0.25);
      l = tone * env;
      r = Math.sin(2 * Math.PI * (f * 1.005) * t) * 0.4 * env + (rand() * 2 - 1) * 0.2 * env;
    } else if (item.id === 'sfx-glitch-zap') {
      const env = Math.exp(-norm * 4.5);
      const mod = Math.sin(2 * Math.PI * 95 * t) * 420;
      const sig = Math.sin(2 * Math.PI * (540 + mod) * t) * env * 0.65;
      l = sig;
      r = -sig * 0.9;
    } else if (item.id === 'sfx-impact-sub') {
      const env = Math.exp(-t * 3.2);
      const freq = 38 + 140 * Math.exp(-t * 14);
      const sub = Math.sin(2 * Math.PI * freq * t) * env * 0.85;
      const crack = (rand() * 2 - 1) * Math.exp(-t * 45) * 0.45;
      l = sub + crack;
      r = sub + crack * 0.8;
    } else if (item.id === 'sfx-impact-punch') {
      const env = Math.exp(-t * 8.5);
      const hit = Math.sin(2 * Math.PI * (70 + 220 * Math.exp(-t * 25)) * t) * env * 0.8;
      l = hit;
      r = hit;
    } else if (item.id === 'sfx-ui-pop') {
      const env = Math.exp(-norm * 6);
      const f = 260 + norm * 680;
      l = Math.sin(2 * Math.PI * f * t) * env * 0.7;
      r = l;
    } else if (item.id === 'sfx-ui-chime') {
      const env = Math.exp(-t * 3.2);
      const sig =
        (Math.sin(2 * Math.PI * 880 * t) * 0.4 +
          Math.sin(2 * Math.PI * 1318.5 * t) * 0.3 +
          Math.sin(2 * Math.PI * 1760 * t) * 0.2) *
        env;
      l = sig;
      r = sig * 0.95;
    } else if (item.id === 'sfx-ui-shutter') {
      const c1 = (rand() * 2 - 1) * Math.exp(-t * 90) * 0.8;
      const c2 = t > 0.06 ? (rand() * 2 - 1) * Math.exp(-(t - 0.06) * 110) * 0.55 : 0;
      l = c1 + c2;
      r = l;
    } else if (item.id === 'sfx-amb-vinyl') {
      const hiss = (rand() * 2 - 1) * 0.03;
      const pop = rand() > 0.9992 ? (rand() * 2 - 1) * 0.45 : 0;
      l = hiss + pop;
      r = hiss * 0.9 + (rand() > 0.9992 ? (rand() * 2 - 1) * 0.35 : 0);
    } else {
      // Soft ocean breeze
      const waveEnv = 0.35 + 0.35 * Math.sin(2 * Math.PI * 0.25 * t);
      const noise = rand() * 2 - 1;
      lpState += 0.04 * (noise - lpState);
      l = lpState * waveEnv;
      r = lpState * (waveEnv * 0.92);
    }

    left[i] = Math.max(-0.98, Math.min(0.98, l * edgeFade));
    right[i] = Math.max(-0.98, Math.min(0.98, r * edgeFade));
  }

  return [left, right];
}

export function synthesizeStarterAudioFile(item: StarterAudioItem): File {
  const [left, right] = synthesizeStarterAudioPcm(item, 44_100);
  const blob = encodePcmToWavBlob([left, right], 44_100);
  return new File([blob], `${item.id}.wav`, { type: 'audio/wav' });
}
