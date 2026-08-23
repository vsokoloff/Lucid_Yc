import type { FileEdit, LoopSignal } from './types.ts'

export type RunUpdate =
  | { type: 'file_edit'; edit: FileEdit; trace: FileEdit[] }
  | { type: 'loop_detected'; signal: LoopSignal; trace: FileEdit[] }
  | { type: 'run_complete'; trace: FileEdit[]; signal: LoopSignal | null }
