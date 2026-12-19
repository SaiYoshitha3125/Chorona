import { create } from 'zustand';
import { Project, createId } from '@/model';
import {
  UniversalExportOptions,
  UniversalExportResult,
  exportProjectUniversal,
} from './multiFormatExporter';

export type ExportJobStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';

export interface ExportQueueJob {
  id: string;
  label: string;
  projectSnapshot: Project;
  options: Omit<UniversalExportOptions, 'signal' | 'onProgress'>;
  status: ExportJobStatus;
  progress: number;
  message: string;
  createdAt: string;
  result?: UniversalExportResult;
  error?: string;
}

interface ExportQueueState {
  jobs: ExportQueueJob[];
  activeJobId: string | null;
  enqueueJob: (
    project: Project,
    options: Omit<UniversalExportOptions, 'signal' | 'onProgress'>,
    label?: string,
  ) => string;
  cancelJob: (jobId: string) => void;
  resumeJob: (jobId: string) => void;
  removeJob: (jobId: string) => void;
  clearCompleted: () => void;
}

const abortControllers = new Map<string, AbortController>();

export const useExportQueueStore = create<ExportQueueState>((set, get) => {
  const processNext = () => {
    const state = get();
    if (state.activeJobId) return;

    const next = state.jobs.find((j) => j.status === 'queued');
    if (!next) return;

    const controller = new AbortController();
    abortControllers.set(next.id, controller);

    set((s) => ({
      activeJobId: next.id,
      jobs: s.jobs.map((j) =>
        j.id === next.id
          ? { ...j, status: 'running', progress: 0.02, message: 'Starting export…', error: undefined }
          : j,
      ),
    }));

    void (async () => {
      try {
        const result = await exportProjectUniversal(next.projectSnapshot, {
          ...next.options,
          signal: controller.signal,
          onProgress: (ev) => {
            set((s) => ({
              jobs: s.jobs.map((j) =>
                j.id === next.id
                  ? { ...j, progress: ev.progress, message: ev.message }
                  : j,
              ),
            }));
          },
        });

        set((s) => ({
          activeJobId: s.activeJobId === next.id ? null : s.activeJobId,
          jobs: s.jobs.map((j) =>
            j.id === next.id
              ? {
                  ...j,
                  status: 'completed',
                  progress: 1,
                  message: `Ready (${(result.sizeBytes / 1024).toFixed(1)} KB)`,
                  result,
                }
              : j,
          ),
        }));
      } catch (err) {
        const aborted = err instanceof DOMException && err.name === 'AbortError';
        set((s) => ({
          activeJobId: s.activeJobId === next.id ? null : s.activeJobId,
          jobs: s.jobs.map((j) =>
            j.id === next.id
              ? {
                  ...j,
                  status: aborted ? 'cancelled' : 'failed',
                  message: aborted
                    ? 'Cancelled — click Resume to re-run'
                    : err instanceof Error
                      ? err.message
                      : 'Export failed',
                  error: aborted ? undefined : err instanceof Error ? err.message : String(err),
                }
              : j,
          ),
        }));
      } finally {
        abortControllers.delete(next.id);
        setTimeout(() => processNext(), 0);
      }
    })();
  };

  return {
    jobs: [],
    activeJobId: null,

    enqueueJob: (project, options, label) => {
      const id = createId('exp');
      const snapshot: Project = structuredClone(project);
      const job: ExportQueueJob = {
        id,
        label: label ?? `${project.name} (${options.format.toUpperCase()})`,
        projectSnapshot: snapshot,
        options,
        status: 'queued',
        progress: 0,
        message: 'Queued…',
        createdAt: new Date().toISOString(),
      };
      set((s) => ({ jobs: [job, ...s.jobs] }));
      setTimeout(() => processNext(), 0);
      return id;
    },

    cancelJob: (jobId) => {
      const ctrl = abortControllers.get(jobId);
      if (ctrl) {
        ctrl.abort();
      } else {
        set((s) => ({
          jobs: s.jobs.map((j) =>
            j.id === jobId && j.status === 'queued'
              ? { ...j, status: 'cancelled', message: 'Cancelled — click Resume to re-run' }
              : j,
          ),
        }));
      }
    },

    resumeJob: (jobId) => {
      set((s) => ({
        jobs: s.jobs.map((j) =>
          j.id === jobId && (j.status === 'cancelled' || j.status === 'failed')
            ? { ...j, status: 'queued', progress: 0, message: 'Re-queued…', error: undefined }
            : j,
        ),
      }));
      setTimeout(() => processNext(), 0);
    },

    removeJob: (jobId) => {
      const ctrl = abortControllers.get(jobId);
      if (ctrl) ctrl.abort();
      set((s) => ({
        jobs: s.jobs.filter((j) => j.id !== jobId),
      }));
    },

    clearCompleted: () => {
      set((s) => ({
        jobs: s.jobs.filter((j) => j.status === 'queued' || j.status === 'running'),
      }));
    },
  };
});
