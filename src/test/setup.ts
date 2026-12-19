import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';

// In jsdom, HTMLCanvasElement.prototype.getContext logs "Not implemented" to stderr
// when called without a native canvas binding. Returning null cleanly exercises
// Chorona's deterministic headless fallback without noisy stderr logs.
if (typeof HTMLCanvasElement !== 'undefined') {
  HTMLCanvasElement.prototype.getContext = (() =>
    null) as unknown as typeof HTMLCanvasElement.prototype.getContext;
}
