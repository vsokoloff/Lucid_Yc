import { createHash } from 'node:crypto'
import type { FileEdit, LoopSignal } from './types.ts'

const shortHash = (content: string): string =>
  createHash('sha256').update(content).digest('hex').slice(0, 6)

/** Renders detector input and output without making any detection decisions. */
export function printDemo(edits: FileEdit[], signal: LoopSignal | null): void {
  console.log('LUCID / Agent trace')

  for (const edit of [...edits].sort((left, right) => left.turn - right.turn)) {
    console.log(
      `turn ${String(edit.turn).padEnd(2)} ${edit.file.padEnd(16)} ${shortHash(edit.content)}`,
    )
  }

  console.log('')

  if (!signal) {
    console.log('No repeated file state detected.')
    return
  }

  const evidence = edits
    .filter(
      (edit) =>
        edit.file === signal.file &&
        edit.turn >= signal.firstSeenTurn &&
        edit.turn <= signal.repeatedAtTurn,
    )
    .sort((left, right) => left.turn - right.turn)
    .map((edit) => shortHash(edit.content))
    .join(' -> ')

  console.log('ISSUE FOUND: repeated file state')
  console.log(
    `${signal.file} returned to its turn-${signal.firstSeenTurn} state at turn ${signal.repeatedAtTurn}.`,
  )
  console.log(`Evidence: ${evidence}`)
}
