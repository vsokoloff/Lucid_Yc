import type { FileEdit } from './types.js'

const originalAuth = 'def get_user(id): return None'
const resultAuth = 'def get_user(id): return Result.ok(None)'
const cachedAuth = 'def get_user(id): return cache.get(id)'

export const loopingEdits: FileEdit[] = [
  { turn: 1, file: 'auth.py', content: originalAuth },
  { turn: 2, file: 'auth.py', content: resultAuth },
  { turn: 3, file: 'auth.py', content: originalAuth },
]

export const healthyEdits: FileEdit[] = [
  { turn: 1, file: 'auth.py', content: originalAuth },
  { turn: 2, file: 'auth.py', content: resultAuth },
  { turn: 3, file: 'auth.py', content: cachedAuth },
]
