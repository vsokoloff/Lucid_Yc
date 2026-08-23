# Lucid: 3-Person Build Workflow

## Goal

Build one reliable thing: detect when a coding agent returns a file to a state it has already tried.

The demo claim is: **Lucid finds a file-state loop and shows the evidence.**

Do not build automated fixes, rollback, LLM diagnosis, a database, authentication, or a polished web app until this demo works.

## First 10 Minutes: Agree Together

Sit together and copy these types into `src/types.ts`. Treat them as the contract between all three tracks.

```ts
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
```

### Exact loop rule

For an individual file, calculate a SHA-256 hash of its complete content after each edit.

- `A -> B -> A` is a loop: fire at turn 3.
- `A -> B -> C` is not a loop.
- `auth.py: A` and `users.py: A` is not a loop: files are tracked separately.
- Do not fire for the first state of a file.
- For this demo, return the **first** loop found, otherwise return `null`.

### Shared function contract

```ts
detectLoop(edits: FileEdit[]): LoopSignal | null
```

### Fixed demo fixture

Everyone uses this exact input during development:

```text
Turn 1: auth.py contains state A
Turn 2: auth.py contains state B
Turn 3: auth.py contains state A   <- loop detected
```

## Repository Layout

```text
src/
  types.ts          # shared contract - agree before splitting
  detect-loop.ts    # Person 1
  demo-fixture.ts   # Person 2
  display.ts        # Person 3
  demo.ts           # connects all pieces
tests/
  detect-loop.test.ts
README.md
```

## Person 1: Detector Owner

### Mission

Write the small, trustworthy core that decides whether the event sequence contains a loop.

### Build

1. Create `src/detect-loop.ts`.
2. Hash `edit.content` using Node's built-in `crypto` module.
3. Maintain a per-file record of hashes already seen and the turn they first appeared.
4. Walk through edits in turn order.
5. When a hash for the same file reappears, return a `LoopSignal` containing the file, first turn, current turn, and hash.
6. Return `null` if no repetition is found.

### Tests to write first

1. Detects `A -> B -> A` for `auth.py`.
2. Does not detect `A -> B -> C`.
3. Does not confuse equal content in two different files.
4. Reports the correct first and repeated turns.

### Definition of done

- `detectLoop` compiles.
- All four tests pass.
- It imports only types from `src/types.ts` and takes no dependency on the UI or simulator.

### Handoff to the team

Tell Person 2 and Person 3: “Call `detectLoop(edits)` and handle either a `LoopSignal` or `null`.” Do not change the shared types silently.

## Person 2: Simulator / Event Producer Owner

### Mission

Produce deterministic `FileEdit[]` data that feels like a coding-agent trace. This is the patient for the demo.

### Build

1. Create `src/demo-fixture.ts`.
2. Export `loopingEdits: FileEdit[]` using the agreed A -> B -> A sequence.
3. Make the file contents realistic enough to read, such as two competing implementations of `auth.py`.
4. Export a second fixture, `healthyEdits`, with A -> B -> C, for a no-loop demonstration or test.
5. Create `src/demo.ts`; import `loopingEdits`, call `detectLoop(loopingEdits)`, then call Person 3's display function.

### Suggested fixture

```ts
export const loopingEdits: FileEdit[] = [
  { turn: 1, file: 'auth.py', content: 'def get_user(id): return None' },
  { turn: 2, file: 'auth.py', content: 'def get_user(id): return Result.ok(None)' },
  { turn: 3, file: 'auth.py', content: 'def get_user(id): return None' },
]
```

### Definition of done

- The fixture is hard-coded and repeatable; no network, LLM, or real agent is required.
- `demo.ts` is the one entry point for `npm run demo`.
- It passes `FileEdit[]` directly to Person 1's detector.

### Handoff to the team

Tell Person 1 if the fixture reveals an ambiguity in the detector rule. Tell Person 3 the exact event order so their timeline matches it.

## Person 3: Display and Demo Owner

### Mission

Make the detection understandable in five seconds. A judge should see what changed, what repeated, and why that is an issue.

### Build

1. Create `src/display.ts`.
2. Export a function such as:

   ```ts
   printDemo(edits: FileEdit[], signal: LoopSignal | null): void
   ```

3. Print one readable line per edit: turn number, file name, and shortened hash or state label.
4. If `signal` exists, print a visually distinct result with the file and the two relevant turns.
5. If `signal` is `null`, print `No repeated file state detected.`
6. Add a brief explanation: `auth.py returned to the exact state from turn 1 at turn 3.`

### Target output

```text
LUCID / Agent trace
turn 1  auth.py  8f3c9a
turn 2  auth.py  b21d40
turn 3  auth.py  8f3c9a

ISSUE FOUND: repeated file state
auth.py returned to its turn-1 state at turn 3.
Evidence: 8f3c9a -> b21d40 -> 8f3c9a
```

### Definition of done

- It consumes the shared types only; it does not perform detection itself.
- The output works in a plain terminal and is understandable without explanation.
- The positive and no-loop states both render cleanly.

### Handoff to the team

Once Person 2 has `demo.ts`, make it call `printDemo(loopingEdits, detectLoop(loopingEdits))`.

## Integration Checkpoints

### At 30 minutes

- Shared types committed or copied into place.
- Person 1 has a passing positive detector test.
- Person 2 has the looping fixture.
- Person 3 has a static mock of the target output.

### At 60 minutes

Run the entire path together:

```text
fixture -> detector -> signal -> terminal output
```

If the terminal does not show a real loop, all three people stop feature work and fix this path together.

### At 90 minutes

- Add the no-loop test/fixture.
- Make `npm run demo` work from a clean terminal.
- Add setup and run instructions to `README.md`.

### Before presenting

1. Run the looping demo three times.
2. Run the no-loop demo once.
3. Have one person narrate while two people operate.
4. Keep the demo under 60 seconds.

## Integration Rules

- Nobody changes `src/types.ts` without a 2-minute team discussion.
- Pull or copy everyone’s work together at each checkpoint; do not wait until the end.
- Keep dependencies minimal: Node/TypeScript and built-in `crypto` are enough.
- Prefer a terminal demo over a web UI if time becomes tight.
- If anything must be cut, cut polish first, never the real A -> B -> A detection.

## Final Demo Script

“We record the state of each file after every agent edit. Lucid hashes the full file content and tracks that hash per file. Here, the agent changes `auth.py`, then returns it to the exact state it tried earlier. Lucid detects that repetition at turn 3 and shows the evidence. This is a deterministic issue detector: no LLM is required to decide whether the loop occurred.”
