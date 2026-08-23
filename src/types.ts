export type FileEdit = {
  turn: number
  file: string
  content: string
}

export type LoopSignal = {
  detected: true
  file: string
  firstSeenTurn: number
  repeatedAtTurn: number
  hash: string
}

