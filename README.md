# Lucid

Lucid detects the first time a coding agent returns an individual file to a complete content state it has already tried. It uses a SHA-256 hash of each post-edit file state and tracks hashes separately per file.

## Requirements

- Node.js 22 or later

Install the development dependencies once:

```sh
npm install
```

The run commands compile TypeScript to `dist/` before executing it, so they work without Node's experimental TypeScript type stripping.

## Run the current demo

The default demo prints the looping trace in the terminal, starts the clinical website, and opens the looping case in your browser:

```sh
npm run demo
```

The website is served at [http://127.0.0.1:3000](http://127.0.0.1:3000). If it does not open automatically, visit that address manually. Press `Ctrl+C` in the terminal when you are finished.

The default case shows `auth.py` returning from state B to its exact state A. The activity log marks turns 1 and 3 as the critical evidence, and the diagnosis panel explains the repeated SHA-256 hash.

To run the healthy `A -> B -> C` case instead:

```sh
npm run demo:healthy
```

It opens the healthy clinical record, which reports `No repeated file state detected.`

## Run only the clinical website

```sh
npm run web
```

Then open [http://127.0.0.1:3000](http://127.0.0.1:3000). The site defaults to the looping trace; use its case selector to switch to the healthy trace.

The website uses the same deterministic fixtures and `detectLoop()` function as the terminal demo. Set a different local port when needed:

```sh
PORT=4173 npm run web
```

## Use the live OpenAI agent

The fixture demos, website, and test suite do **not** require an OpenAI key. Only a command that sends a real prompt to OpenAI needs the following setup.

Create a local `.env` file in the repository root. It is ignored by Git and must never be committed:

```text
OPENAI_API_KEY=your_openai_api_key
OPENAI_MODEL=gpt-5.6
```

Before running a live OpenAI command, load those values into the current terminal session:

```sh
set -a
source .env
set +a
```

Run those three commands once for each new terminal session. Node does not load `.env` files automatically in this project. The live agent writes only inside an ignored `.lucid-workspace/` sandbox, then feeds the resulting file states into Lucid's existing observer and loop detector.

## Run the tests

```sh
npm test
```

The suite verifies loop detection, sandboxed agent-file activity, API view models, and the web server in addition to the healthy and looping fixture cases.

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
