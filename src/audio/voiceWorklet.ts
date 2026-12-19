/**
 * Inline-Blob AudioWorkletProcessor implementing real-time granular pitch shifting,
 * ring modulation (robot voice), and soft-clip saturation (megaphone/radio).
 *
 * Loading via a Blob URL guarantees 100% offline/PWA and GitHub/Cloudflare Pages
 * compatibility regardless of deployment base path.
 */

export const VOICE_WORKLET_PROCESSOR_NAME = 'chorona-voice-processor';

const VOICE_WORKLET_SOURCE = `
class ChoronaVoiceProcessor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: 'pitchSemitones', defaultValue: 0, minValue: -12, maxValue: 12 },
      { name: 'ringModHz', defaultValue: 0, minValue: 0, maxValue: 400 },
      { name: 'drive', defaultValue: 0, minValue: 0, maxValue: 1 },
    ];
  }

  constructor() {
    super();
    this.bufSize = 4096;
    this.grainLen = 1024;
    this.ringL = new Float32Array(this.bufSize);
    this.ringR = new Float32Array(this.bufSize);
    this.writeIdx = 0;
    this.phaseA = 0;
    this.phaseB = 0.5;
    this.modPhase = 0;
  }

  readInterp(buf, pos) {
    const size = this.bufSize;
    const wrapped = ((pos % size) + size) % size;
    const i0 = Math.floor(wrapped);
    const i1 = (i0 + 1) % size;
    const frac = wrapped - i0;
    return buf[i0] + (buf[i1] - buf[i0]) * frac;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    const output = outputs[0];
    if (!input || input.length === 0 || !output || output.length === 0) {
      return true;
    }

    const inL = input[0];
    const inR = input[1] || input[0];
    const outL = output[0];
    const outR = output[1] || output[0];

    const semitones = parameters.pitchSemitones[0];
    const ringHz = parameters.ringModHz[0];
    const drive = parameters.drive[0];
    const pitchRatio = Math.pow(2, semitones / 12);
    const phaseInc = (1 - pitchRatio) / this.grainLen;
    const modInc = (2 * Math.PI * ringHz) / sampleRate;

    for (let i = 0; i < outL.length; i++) {
      this.ringL[this.writeIdx] = inL[i] || 0;
      this.ringR[this.writeIdx] = inR[i] || 0;

      let l, r;
      if (Math.abs(semitones) < 0.05) {
        l = inL[i] || 0;
        r = inR[i] || 0;
      } else {
        this.phaseA = (this.phaseA + phaseInc + 1) % 1;
        this.phaseB = (this.phaseB + phaseInc + 1) % 1;

        const wA = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.phaseA);
        const wB = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.phaseB);
        const posA = this.writeIdx - this.phaseA * this.grainLen;
        const posB = this.writeIdx - this.phaseB * this.grainLen;

        l = this.readInterp(this.ringL, posA) * wA + this.readInterp(this.ringL, posB) * wB;
        r = this.readInterp(this.ringR, posA) * wA + this.readInterp(this.ringR, posB) * wB;
      }

      if (ringHz > 1) {
        const carrier = Math.sin(this.modPhase);
        this.modPhase = (this.modPhase + modInc) % (2 * Math.PI);
        l = l * (0.35 + 0.65 * carrier);
        r = r * (0.35 + 0.65 * carrier);
      }

      if (drive > 0.01) {
        const k = 1 + drive * 8;
        l = Math.tanh(l * k) / Math.tanh(k);
        r = Math.tanh(r * k) / Math.tanh(k);
      }

      outL[i] = l;
      if (output[1]) outR[i] = r;

      this.writeIdx = (this.writeIdx + 1) % this.bufSize;
    }

    return true;
  }
}

registerProcessor('${VOICE_WORKLET_PROCESSOR_NAME}', ChoronaVoiceProcessor);
`;

const registeredContexts = new WeakSet<BaseAudioContext>();

export async function ensureVoiceWorkletRegistered(ctx: BaseAudioContext): Promise<boolean> {
  if (registeredContexts.has(ctx)) return true;
  if (!ctx.audioWorklet || typeof Blob === 'undefined' || typeof URL === 'undefined') {
    return false;
  }

  const blob = new Blob([VOICE_WORKLET_SOURCE], { type: 'application/javascript' });
  const url = URL.createObjectURL(blob);
  try {
    await ctx.audioWorklet.addModule(url);
    registeredContexts.add(ctx);
    return true;
  } catch {
    return false;
  } finally {
    URL.revokeObjectURL(url);
  }
}
