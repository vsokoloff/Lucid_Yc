# Lucid

Lucid detects the first time a coding agent returns an individual file to a complete content state it has already tried. It uses a SHA-256 hash of each post-edit file state and tracks hashes separately per file.

## Requirements

- Node.js 22.18 or later (the scripts use Node's built-in TypeScript type stripping)

No dependencies or network access are required.

## Run the demos

```sh
npm run demo
```

This runs the fixed `auth.py` A -> B -> A fixture and reports a repeated file state at turn 3.

```sh
npm run demo:healthy
```

This runs the A -> B -> C fixture and reports that no repeated file state was detected.

## Run the tests

```sh
npm test
```

The test suite verifies loop detection, a healthy sequence, per-file isolation, and the reported turns.

## Project structure

```text
src/types.ts          Shared FileEdit and LoopSignal contract
src/detect-loop.ts    SHA-256 loop detector
src/demo-fixture.ts   Deterministic looping and healthy traces
src/display.ts        Terminal renderer
src/demo.ts           Demo entry point
tests/detect-loop.test.ts
```

See [WORKFLOW.md](WORKFLOW.md) for the three-person build plan and presentation script.
