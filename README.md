# Lucid

Lucid detects when a coding agent returns an individual file to an exact content state it has already tried.

## Team layout

- `src/types.ts` — shared contract; change only by team agreement.
- `src/detect-loop.ts` — detector (Person 1).
- `src/demo-fixture.ts` and `src/demo.ts` — deterministic fixtures and entry point (Person 2).
- `src/display.ts` — terminal output (Person 3).
- `tests/detect-loop.test.ts` — detector tests.

## Development

Install dependencies, then run the relevant command:

```sh
npm install
npm run build
npm test
npm run demo
```

The demo contract is `detectLoop(edits: FileEdit[]): LoopSignal | null`. It must detect `A -> B -> A` only when the same file returns to the same complete-content SHA-256 hash.
