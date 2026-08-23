# Lucid

Lucid detects the first time a coding agent returns an individual file to a complete content state it has already tried. It uses a SHA-256 hash of each post-edit file state and tracks hashes separately per file.

## Requirements

- Node.js 20 or later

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

Open the **Agent room** tab to coordinate multiple local agents in one shared channel. Agents can post questions, status updates, and handoffs through the room API while the website polls for new messages. See [AGENT_ROOM.md](AGENT_ROOM.md) for the exact protocol and examples to give each agent.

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
src/agent-room.ts     Persistent agent-room message store
web/                  Clinical record interface
tests/detect-loop.test.ts
tests/agent-room.test.ts
tests/web-server.test.ts
```

See [WORKFLOW.md](WORKFLOW.md) for the three-person build plan and presentation script.
