/**
 * Experimental BYOK (Bring-Your-Own-Key) Generative Video & Image Plugin Interface.
 *
 * HARD CONSTRAINT:
 * - Strictly DISABLED BY DEFAULT.
 * - Zero built-in paid API keys, zero vendor billing, zero background calls.
 * - Users who want generative image or video can explicitly opt in and supply
 *   their own API key and endpoint (including self-hosted local ComfyUI/A1111 bridges).
 */

export type GenerativeMediaKind = 'image' | 'video';

export interface ByokPluginCredentials {
  apiKey: string;
  endpoint: string;
}

export interface GenerativeMediaRequest {
  kind: GenerativeMediaKind;
  prompt: string;
  aspectRatio: '16:9' | '9:16' | '1:1';
  durationSec?: number;
}

export interface GenerativeMediaResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  providerId: string;
}

export interface GenerativeMediaPlugin {
  id: string;
  name: string;
  supportedKinds: GenerativeMediaKind[];
  description: string;
  defaultEndpoint: string;
  requiresApiKey: boolean;
  generate: (
    request: GenerativeMediaRequest,
    credentials: ByokPluginCredentials,
    fetchImpl?: typeof fetch,
  ) => Promise<GenerativeMediaResult>;
}

export interface PluginRegistrationState {
  plugin: GenerativeMediaPlugin;
  /** Always false until explicitly enabled by the user. */
  enabled: boolean;
  credentials: ByokPluginCredentials;
}

function decodeBase64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',')[1] : b64;
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Built-in Adapter 1 (Disabled by default): OpenAI-compatible Images API
 * Works with any self-hosted or user-paid OpenAI-compatible `/v1/images/generations` endpoint.
 */
export const openAiCompatibleImagePlugin: GenerativeMediaPlugin = {
  id: 'byok-openai-image',
  name: 'OpenAI-Compatible Image Generator (BYOK)',
  supportedKinds: ['image'],
  description:
    'Connect your own OpenAI-compatible image endpoint (or local SD/ComfyUI OpenAI bridge).',
  defaultEndpoint: 'https://api.openai.com/v1/images/generations',
  requiresApiKey: true,
  async generate(request, credentials, fetchImpl = fetch) {
    const size =
      request.aspectRatio === '9:16'
        ? '1024x1792'
        : request.aspectRatio === '16:9'
          ? '1792x1024'
          : '1024x1024';

    const resp = await fetchImpl(credentials.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${credentials.apiKey.trim()}`,
      },
      body: JSON.stringify({
        prompt: request.prompt,
        size,
        response_format: 'b64_json',
      }),
    });
    if (!resp.ok) {
      throw new Error(`BYOK Image endpoint returned HTTP ${resp.status}.`);
    }
    const json = (await resp.json()) as {
      data?: { b64_json?: string; url?: string }[];
    };
    const first = json.data?.[0];
    if (first?.b64_json) {
      const bytes = decodeBase64ToUint8Array(first.b64_json);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      return {
        blob: new Blob([copy.buffer], { type: 'image/png' }),
        filename: `byok_image_${Date.now()}.png`,
        mimeType: 'image/png',
        providerId: this.id,
      };
    }
    if (first?.url) {
      const imgResp = await fetchImpl(first.url);
      if (!imgResp.ok) throw new Error('Failed to fetch generated image URL.');
      const blob = await imgResp.blob();
      return {
        blob,
        filename: `byok_image_${Date.now()}.png`,
        mimeType: blob.type || 'image/png',
        providerId: this.id,
      };
    }
    throw new Error('BYOK Image response did not contain b64_json or url.');
  },
};

/**
 * Built-in Adapter 2 (Disabled by default): Open Webhook Generative Video / Image Bridge
 * Lets users point Chorona to their own ComfyUI server, Replicate proxy, or custom video endpoint.
 */
export const customWebhookVideoPlugin: GenerativeMediaPlugin = {
  id: 'byok-custom-video-webhook',
  name: 'Custom Video / Image Webhook (BYOK / Self-Hosted)',
  supportedKinds: ['video', 'image'],
  description:
    'Send prompts to your own self-hosted GPU webhook or user-paid generative video endpoint.',
  defaultEndpoint: 'http://localhost:8188/chorona/generate',
  requiresApiKey: false,
  async generate(request, credentials, fetchImpl = fetch) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (credentials.apiKey.trim()) {
      headers.Authorization = `Bearer ${credentials.apiKey.trim()}`;
    }
    const resp = await fetchImpl(credentials.endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(request),
    });
    if (!resp.ok) {
      throw new Error(`BYOK Webhook returned HTTP ${resp.status}.`);
    }
    const json = (await resp.json()) as { base64?: string; url?: string; mimeType?: string };
    const fallbackMime = request.kind === 'video' ? 'video/mp4' : 'image/png';
    const ext = request.kind === 'video' ? 'mp4' : 'png';
    if (json.base64) {
      const bytes = decodeBase64ToUint8Array(json.base64);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      const mimeType = json.mimeType || fallbackMime;
      return {
        blob: new Blob([copy.buffer], { type: mimeType }),
        filename: `byok_${request.kind}_${Date.now()}.${ext}`,
        mimeType,
        providerId: this.id,
      };
    }
    if (json.url) {
      const mediaResp = await fetchImpl(json.url);
      if (!mediaResp.ok) throw new Error('Failed to download generated media URL.');
      const blob = await mediaResp.blob();
      return {
        blob,
        filename: `byok_${request.kind}_${Date.now()}.${ext}`,
        mimeType: json.mimeType || blob.type || fallbackMime,
        providerId: this.id,
      };
    }
    throw new Error('BYOK Webhook response must return either { base64 } or { url }.');
  },
};

/**
 * Isolated registry managing opt-in BYOK generative media plugins.
 * Every registered plugin starts disabled by default (`enabled: false`).
 */
export class ByokPluginRegistry {
  private entries = new Map<string, PluginRegistrationState>();

  constructor(initialPlugins: GenerativeMediaPlugin[] = []) {
    for (const plugin of initialPlugins) {
      this.registerPlugin(plugin);
    }
  }

  registerPlugin(plugin: GenerativeMediaPlugin): void {
    this.entries.set(plugin.id, {
      plugin,
      enabled: false, // Hard constraint: ALWAYS disabled by default
      credentials: {
        apiKey: '',
        endpoint: plugin.defaultEndpoint,
      },
    });
  }

  listPlugins(): PluginRegistrationState[] {
    return Array.from(this.entries.values());
  }

  getPlugin(pluginId: string): PluginRegistrationState | undefined {
    return this.entries.get(pluginId);
  }

  setPluginEnabled(pluginId: string, enabled: boolean): void {
    const entry = this.entries.get(pluginId);
    if (!entry) throw new Error(`Unknown BYOK plugin: ${pluginId}`);
    entry.enabled = enabled;
  }

  setCredentials(pluginId: string, credentials: Partial<ByokPluginCredentials>): void {
    const entry = this.entries.get(pluginId);
    if (!entry) throw new Error(`Unknown BYOK plugin: ${pluginId}`);
    entry.credentials = {
      ...entry.credentials,
      ...credentials,
    };
  }

  async runGeneration(
    pluginId: string,
    request: GenerativeMediaRequest,
    fetchImpl: typeof fetch = fetch,
  ): Promise<GenerativeMediaResult> {
    const entry = this.entries.get(pluginId);
    if (!entry) {
      throw new Error(`Unknown BYOK plugin "${pluginId}".`);
    }
    if (!entry.enabled) {
      throw new Error(
        `BYOK plugin "${entry.plugin.name}" is disabled by default. Enable it explicitly and supply your own endpoint/key to run cloud generation.`,
      );
    }
    if (!entry.credentials.endpoint.trim()) {
      throw new Error(`Provide an endpoint URL for "${entry.plugin.name}".`);
    }
    if (entry.plugin.requiresApiKey && !entry.credentials.apiKey.trim()) {
      throw new Error(`Provide your own API key for "${entry.plugin.name}".`);
    }
    if (!entry.plugin.supportedKinds.includes(request.kind)) {
      throw new Error(`Plugin "${entry.plugin.name}" does not support ${request.kind} generation.`);
    }
    if (!request.prompt.trim()) {
      throw new Error('Prompt cannot be empty.');
    }

    return entry.plugin.generate(request, entry.credentials, fetchImpl);
  }
}

export const defaultByokRegistry = new ByokPluginRegistry([
  openAiCompatibleImagePlugin,
  customWebhookVideoPlugin,
]);
