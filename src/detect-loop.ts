import { createHash } from 'node:crypto'
import type { FileEdit, LoopSignal } from './types.ts'

function hashContent(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

/**
 * Finds the first point where one file returns to a complete content state it
 * had at an earlier turn. Edits are evaluated in chronological turn order.
 */
export function detectLoop(edits: FileEdit[]): LoopSignal | null {
  const seenHashesByFile = new Map<string, Map<string, number>>()
  const editsInTurnOrder = [...edits].sort((left, right) => left.turn - right.turn)

  for (const edit of editsInTurnOrder) {
    const hash = hashContent(edit.content)
    let seenHashes = seenHashesByFile.get(edit.file)

    if (!seenHashes) {
      seenHashes = new Map<string, number>()
      seenHashesByFile.set(edit.file, seenHashes)
    }

    const firstSeenTurn = seenHashes.get(hash)
    if (firstSeenTurn !== undefined) {
      return {
        detected: true,
        file: edit.file,
        firstSeenTurn,
        repeatedAtTurn: edit.turn,
        hash,
      }
    }

    seenHashes.set(hash, edit.turn)
  }

  return null
}
