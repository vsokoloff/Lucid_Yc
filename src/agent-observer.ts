import { readFile } from 'node:fs/promises'
import { isAbsolute, relative, resolve, sep } from 'node:path'
import { detectLoop } from './detect-loop.ts'
import type { FileEdit, LoopSignal } from './types.ts'

export type ObserverUpdate = {
  edit: FileEdit
  trace: FileEdit[]
  signal: LoopSignal | null
}

/**
 * Records the final, on-disk content of an agent write. Call this only after
 * the backend file tool has successfully completed a write.
 */
export class AgentObserver {
  private readonly edits: FileEdit[] = []
  private nextTurn = 1

  constructor(private readonly workspaceRoot: string) {}

  get trace(): FileEdit[] {
    return [...this.edits]
  }

  async recordSuccessfulWrite(filePath: string): Promise<ObserverUpdate> {
    const { absolutePath, relativePath } = this.resolveWorkspaceFile(filePath)
    const content = await readFile(absolutePath, 'utf8')
    const edit: FileEdit = {
      turn: this.nextTurn++,
      file: relativePath,
      content,
    }

    this.edits.push(edit)
    const trace = this.trace

    return {
      edit,
      trace,
      signal: detectLoop(trace),
    }
  }

  private resolveWorkspaceFile(filePath: string): {
    absolutePath: string
    relativePath: string
  } {
    if (!filePath || isAbsolute(filePath)) {
      throw new Error('Observer paths must be non-empty and relative to the workspace.')
    }

    const workspace = resolve(this.workspaceRoot)
    const absolutePath = resolve(workspace, filePath)
    const relativePath = relative(workspace, absolutePath)

    if (
      !relativePath ||
      relativePath === '..' ||
      relativePath.startsWith(`..${sep}`) ||
      isAbsolute(relativePath)
    ) {
      throw new Error('Observer path must remain inside the workspace.')
    }

    return {
      absolutePath,
      relativePath: relativePath.split(sep).join('/'),
    }
  }
}
