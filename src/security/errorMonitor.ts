import { create } from 'zustand';
import { redactSecrets } from './sanitizer';

export type ErrorSeverity = 'info' | 'warning' | 'error' | 'fatal';

export interface LocalErrorLogEntry {
  id: string;
  timestamp: string;
  severity: ErrorSeverity;
  source: string;
  message: string;
  stack?: string;
}

const MAX_LOG_ENTRIES = 80;
const ERROR_LOG_STORAGE_KEY = 'chorona:error-logs:v1';

function loadPersistedLogs(): LocalErrorLogEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(ERROR_LOG_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_LOG_ENTRIES) : [];
  } catch {
    return [];
  }
}

function persistLogs(entries: LocalErrorLogEntry[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      ERROR_LOG_STORAGE_KEY,
      JSON.stringify(entries.slice(0, MAX_LOG_ENTRIES)),
    );
  } catch {
    // ignore storage quota errors
  }
}

interface ErrorMonitorState {
  logs: LocalErrorLogEntry[];
  recordEvent: (
    severity: ErrorSeverity,
    source: string,
    errOrMsg: unknown,
  ) => LocalErrorLogEntry;
  clearLogs: () => void;
  exportDiagnosticsJson: () => string;
}

export const useErrorMonitorStore = create<ErrorMonitorState>((set, get) => ({
  logs: loadPersistedLogs(),

  recordEvent: (severity, source, errOrMsg) => {
    const rawMessage =
      errOrMsg instanceof Error ? errOrMsg.message : String(errOrMsg ?? 'Unknown event');
    const rawStack = errOrMsg instanceof Error ? errOrMsg.stack : undefined;

    const entry: LocalErrorLogEntry = {
      id: `err_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toISOString(),
      severity,
      source: redactSecrets(source),
      message: redactSecrets(rawMessage).slice(0, 600),
      stack: rawStack ? redactSecrets(rawStack).slice(0, 1200) : undefined,
    };

    const next = [entry, ...get().logs].slice(0, MAX_LOG_ENTRIES);
    persistLogs(next);
    set({ logs: next });
    return entry;
  },

  clearLogs: () => {
    persistLogs([]);
    set({ logs: [] });
  },

  exportDiagnosticsJson: () => {
    return JSON.stringify(
      {
        app: 'Chorona',
        exportedAt: new Date().toISOString(),
        telemetry: 'disabled (100% local-first diagnostics, secrets redacted)',
        logs: get().logs,
      },
      null,
      2,
    );
  },
}));

let globalMonitorAttached = false;

/**
 * Attaches local-only global `error` and `unhandledrejection` listeners.
 * Zero remote telemetry; all messages are scrubbed for accidental keys/tokens.
 */
export function installLocalErrorMonitor(): void {
  if (globalMonitorAttached || typeof window === 'undefined') return;
  globalMonitorAttached = true;

  window.addEventListener('error', (ev) => {
    useErrorMonitorStore.getState().recordEvent('error', 'window.error', ev.error ?? ev.message);
  });
  window.addEventListener('unhandledrejection', (ev) => {
    useErrorMonitorStore
      .getState()
      .recordEvent('error', 'window.unhandledrejection', ev.reason);
  });
}
