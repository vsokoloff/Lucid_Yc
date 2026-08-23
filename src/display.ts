import { createHash } from 'node:crypto'
import type { FileEdit, LoopSignal } from './types.ts'

const SHORT_HASH_LENGTH = 6

function shortHash(content: string): string {
  return createHash('sha256')
    .update(content)
    .digest('hex')
    .slice(0, SHORT_HASH_LENGTH)
}

/** Renders detector input and output without making any detection decisions. */
export function printDemo(
  edits: FileEdit[],
  signal: LoopSignal | null,
): void {
  const orderedEdits = [...edits].sort((left, right) => left.turn - right.turn)
  const fileColumnWidth = Math.max(
    'file'.length,
    ...orderedEdits.map((edit) => edit.file.length),
  )

  console.log('LUCID / Agent trace')

  for (const edit of orderedEdits) {
    console.log(
      `turn ${String(edit.turn).padEnd(3)} ${edit.file.padEnd(fileColumnWidth)}  ${shortHash(edit.content)}`,
    )
  }

  console.log()

  if (signal === null) {
    console.log('No repeated file state detected.')
    return
  }

  const evidence = orderedEdits
    .filter(
      (edit) =>
        edit.file === signal.file &&
        edit.turn >= signal.firstSeenTurn &&
        edit.turn <= signal.repeatedAtTurn,
    )
    .map((edit) => shortHash(edit.content))
    .join(' -> ')

  console.log('ISSUE FOUND: repeated file state')
  console.log(
    `${signal.file} returned to its turn-${signal.firstSeenTurn} state at turn ${signal.repeatedAtTurn}.`,
  )
  console.log(`Evidence: ${evidence}`)
}
