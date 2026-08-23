# Lucid

Lucid detects the first time a coding agent returns an individual file to a complete content state it has already tried. It uses a SHA-256 hash of each post-edit file state and tracks hashes separately per file.

## Requirements

- Node.js 22 or later

Install the development dependencies once:

```sh
npm install
```

The run commands compile TypeScript to `dist/` before executing it, so they work without Node's experimental TypeScript type stripping.

## Open the clinical website

```sh
npm run web
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000). The website shows the looping trace by default, with every edit on the left and the detector's diagnosis and evidence on the right. Use the case selector to switch to the healthy trace.

The website uses the same fixtures and `detectLoop()` function as the terminal demo. Set a different local port when needed:

```sh
PORT=4173 npm run web
```

## Run the demos

```sh
npm run demo
```

This runs the fixed `auth.py` A -> B -> A fixture, prints the terminal evidence, then opens the clinical HTML record at [http://127.0.0.1:3000/?fixture=looping](http://127.0.0.1:3000/?fixture=looping). Expect the same short hash on turns 1 and 3, followed by the evidence of the loop:

```text
LUCID / Agent trace
turn 1   auth.py  ce9387
turn 2   auth.py  274b01
turn 3   auth.py  ce9387

ISSUE FOUND: repeated file state
auth.py returned to its turn-1 state at turn 3.
Evidence: ce9387 -> 274b01 -> ce9387
```

```sh
npm run demo:healthy
```

This runs the `auth.py` A -> B -> C fixture and opens the clear clinical record. Expect three different states and no issue:

```text
LUCID / Agent trace
turn 1   auth.py  ce9387
turn 2   auth.py  274b01
turn 3   auth.py  0c8c79

No repeated file state detected.
```

## Run the tests

```sh
npm test
```

Expect four passing tests. The suite verifies loop detection, a healthy sequence, per-file isolation, and the reported turns.

## Project structure

```text
src/types.ts          Shared FileEdit and LoopSignal contract
src/detect-loop.ts    SHA-256 loop detector
src/demo-fixture.ts   Deterministic looping and healthy traces
src/display.ts        Terminal renderer
src/demo.ts           Demo entry point
src/web-server.ts     Dependency-free website and trace API
web/                  Clinical record interface
tests/detect-loop.test.ts
tests/web-server.test.ts
```

See [WORKFLOW.md](WORKFLOW.md) for the three-person build plan and presentation script.

## OpenAI agent integration

The optional agent integration runs only on `localhost`. The model can request
`list_files`, `read_file`, and `write_file`; it never receives direct filesystem
access. Each request receives its own disposable workspace, and each successful
`write_file` is recorded by Lucid after the write finishes.

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set `OPENAI_API_KEY` there. Do not commit it.
3. Start the server:

   ```sh
   npm run agent:server
   ```

4. In another terminal, start a run against the disposable workspace:

   ```sh
   curl -X POST http://localhost:3001/run \
     -H 'content-type: application/json' \
     -d '{"prompt":"Edit auth.py to implementation A, change it to implementation B, then restore implementation A."}'
   ```

The JSON response contains `file_edit`, `loop_detected`, and `run_complete`
updates. The loop decision remains the local deterministic `detectLoop` result.
The agent server uses port 3001 by default so the clinical website can remain on
port 3000.

See [OPENAI_AGENT_INTEGRATION.md](OPENAI_AGENT_INTEGRATION.md) for the full
integration contract.
