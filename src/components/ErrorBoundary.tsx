import React from 'react';
import { AlertTriangle, RotateCcw, ShieldCheck } from 'lucide-react';
import {
  listDisasterRecoverySnapshots,
  restoreDisasterSnapshot,
  useErrorMonitorStore,
} from '@/security';
import { useEditorStore } from '@/store/useEditorStore';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

/**
 * Top-level Disaster Recovery ErrorBoundary.
 * Catches unexpected UI crashes, logs redacted diagnostics locally (zero telemetry),
 * and offers 1-tap rollback to the last verified SHA-256 recovery snapshot.
 */
export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error),
    };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo): void {
    useErrorMonitorStore
      .getState()
      .recordEvent('fatal', `ReactErrorBoundary:${info.componentStack?.slice(0, 80) ?? 'ui'}`, error);
  }

  private handleRecoverSnapshot = async () => {
    const snapshots = listDisasterRecoverySnapshots();
    if (snapshots.length > 0) {
      try {
        const restored = await restoreDisasterSnapshot(snapshots[0]);
        useEditorStore.getState().loadProject(restored);
      } catch {
        useEditorStore.getState().resetToDemo();
      }
    } else {
      useEditorStore.getState().resetToDemo();
    }
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const hasSnapshots = listDisasterRecoverySnapshots().length > 0;
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FBF7F2] p-6 text-[#1E1C1A]">
        <div className="flex w-full max-w-md flex-col gap-4 rounded-3xl border border-[#EADFD5] bg-[#FFFDF9] p-6 shadow-[0_12px_36px_rgba(30,28,26,0.08)]">
          <div className="flex items-center gap-2.5 text-[#D66853]">
            <AlertTriangle className="h-6 w-6" />
            <h1 className="text-lg font-bold">Safe-Mode Disaster Recovery</h1>
          </div>
          <p className="text-sm leading-relaxed text-[#6E655F]">
            Chorona caught an unexpected rendering error and protected your project. A redacted
            diagnostic log was saved locally on your device.
          </p>
          <div className="rounded-xl bg-[#FCEAE3] px-3 py-2 font-mono text-xs text-[#8C3D2B]">
            {this.state.message || 'Unexpected UI error'}
          </div>
          <div className="flex flex-col gap-2 pt-1">
            <button
              type="button"
              onClick={() => void this.handleRecoverSnapshot()}
              className="inline-flex items-center justify-center gap-2 rounded-full bg-[#1E1C1A] px-5 py-3 text-sm font-semibold text-white"
            >
              <ShieldCheck className="h-4 w-4 text-[#6A9975]" />
              {hasSnapshots ? 'Restore Last Verified Snapshot' : 'Reload Safe Workspace'}
            </button>
            <button
              type="button"
              onClick={() => {
                useEditorStore.getState().resetToDemo();
                this.setState({ hasError: false, message: '' });
              }}
              className="inline-flex items-center justify-center gap-2 rounded-full border border-[#E5D8CE] px-5 py-2.5 text-xs font-semibold text-[#6E655F]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Start Clean Workspace
            </button>
          </div>
        </div>
      </div>
    );
  }
}
