import { Project } from '@/model';
import { Command, HistoryEntryMeta } from './types';

export interface CommandHistoryOptions {
  /**
   * Maximum undo entries retained. Defaults to Infinity for unlimited undo/redo.
   */
  maxEntries?: number;
  /**
   * Time window (ms) during which sequential commands with matching mergeKey
   * can coalesce into a single undo step. Defaults to 500ms.
   */
  mergeWindowMs?: number;
}

export interface HistoryStepResult {
  project: Project;
  command: Command | null;
}

/**
 * Manages unlimited undo/redo stacks for Project mutations using the Command pattern.
 */
export class CommandHistory {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private readonly maxEntries: number;
  private readonly mergeWindowMs: number;

  constructor(options: CommandHistoryOptions = {}) {
    this.maxEntries = options.maxEntries ?? Number.POSITIVE_INFINITY;
    this.mergeWindowMs = options.mergeWindowMs ?? 500;
  }

  /**
   * Executes a command against `project`, records it on the undo stack,
   * and clears the redo stack.
   */
  execute(project: Project, command: Command): Project {
    const nextProject = command.execute(project);

    const previous = this.undoStack[this.undoStack.length - 1];
    const withinWindow =
      previous !== undefined &&
      command.timestamp - previous.timestamp <= this.mergeWindowMs;

    if (
      previous &&
      withinWindow &&
      previous.mergeKey !== undefined &&
      previous.mergeKey === command.mergeKey &&
      previous.canMergeWith?.(command) &&
      previous.mergeWith
    ) {
      this.undoStack[this.undoStack.length - 1] = previous.mergeWith(command);
    } else {
      this.undoStack.push(command);
      if (this.undoStack.length > this.maxEntries) {
        this.undoStack.shift();
      }
    }

    // Any new edit invalidates the redo branch.
    this.redoStack = [];
    return nextProject;
  }

  /**
   * Undoes the most recent command, moving it onto the redo stack.
   */
  undo(project: Project): HistoryStepResult {
    const command = this.undoStack.pop();
    if (!command) {
      return { project, command: null };
    }
    const restored = command.undo(project);
    this.redoStack.push(command);
    return { project: restored, command };
  }

  /**
   * Re-executes the most recently undone command, moving it back to the undo stack.
   */
  redo(project: Project): HistoryStepResult {
    const command = this.redoStack.pop();
    if (!command) {
      return { project, command: null };
    }
    const reapplied = command.execute(project);
    this.undoStack.push(command);
    return { project: reapplied, command };
  }

  canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get undoCount(): number {
    return this.undoStack.length;
  }

  get redoCount(): number {
    return this.redoStack.length;
  }

  getUndoEntries(): HistoryEntryMeta[] {
    return this.undoStack.map(({ id, type, label, timestamp }) => ({
      id,
      type,
      label,
      timestamp,
    }));
  }

  getRedoEntries(): HistoryEntryMeta[] {
    return this.redoStack.map(({ id, type, label, timestamp }) => ({
      id,
      type,
      label,
      timestamp,
    }));
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }
}
