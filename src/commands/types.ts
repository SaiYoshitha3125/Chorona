import { Project } from '@/model';

/**
 * Every mutation to the Project model MUST flow through a Command.
 * Commands are pure with respect to Project state: execute() and undo()
 * return a new immutable Project object without mutating the input reference.
 */
export interface Command {
  readonly id: string;
  readonly type: string;
  readonly label: string;
  readonly timestamp: number;
  /**
   * Optional coalescing key. Sequential commands with the same mergeKey
   * executed within CommandHistory's merge window may be collapsed into one
   * undo entry (e.g. dragging a transform slider or moving a clip).
   */
  readonly mergeKey?: string;

  /** Applies the mutation and returns the updated Project. */
  execute(project: Project): Project;

  /** Reverts the mutation and returns the restored Project. */
  undo(project: Project): Project;

  /** Optional predicate allowing consecutive commands to coalesce. */
  canMergeWith?(next: Command): boolean;

  /** Produces a single combined command whose undo restores the first command's pre-state. */
  mergeWith?(next: Command): Command;
}

export interface HistoryEntryMeta {
  id: string;
  type: string;
  label: string;
  timestamp: number;
}
