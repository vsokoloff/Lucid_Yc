import type { FileEdit } from './types.ts'

export const loopingEdits: FileEdit[] = [
  {
    turn: 1,
    file: 'auth.py',
    content: 'def get_user(id):\n    return None\n',
  },
  {
    turn: 2,
    file: 'auth.py',
    content: 'def get_user(id):\n    return Result.ok(None)\n',
  },
  {
    turn: 3,
    file: 'auth.py',
    content: 'def get_user(id):\n    return None\n',
  },
]

export const healthyEdits: FileEdit[] = [
  {
    turn: 1,
    file: 'auth.py',
    content: 'def get_user(id):\n    return None\n',
  },
  {
    turn: 2,
    file: 'auth.py',
    content: 'def get_user(id):\n    return Result.ok(None)\n',
  },
  {
    turn: 3,
    file: 'auth.py',
    content: 'def get_user(id):\n    return User(id=id)\n',
  },
]
