# Tasks

## 1. Prove the replacement runtime

- [x] Reproduce the 600-iteration concatenation failure with the pinned V 0.5.2 direct WASM compiler. Record initial pages and allocation behavior.
- [x] Prototype V → C → Emscripten with a GC build that executes the same repro in a browser. Record exact compiler, linker, GC, initialization, and export settings.
- [x] Verify under repeated bounded calls that unreachable allocations are reclaimed and storage is reused, while live persistent V state remains valid. A larger initial memory or a growing leak does not pass.
- [x] Add a repeatable browser memory procedure that exercises the checked frontend generated-C transform, verifies string bytes and heap reuse, and can be run against a future V installation.
- [x] If the GC configuration cannot meet these criteria, stop and revise the design; do not substitute a preset memory increase.

## 2. Replace the browser build path

- [x] Keep native backend compilation, backend routes, and server deployment on their existing build path; verify their build outputs and commands are unchanged.
- [x] Build local `#lib/*.v` universal modules through V's C backend and Emscripten, with deterministic outputs and actionable compiler errors.
- [x] Build universal npm V libraries through the same pipeline; retain server-only import boundaries and existing export checks.
- [x] Package the required Emscripten JS/WASM assets for development and production, including correct runtime initialization and caching.

## 3. Define and implement the call boundary

- [x] Define a stable Swelte-facing ABI for numeric, bool, void, and string parameters and returns. Adapt generated stubs and SDK calls to the new exports.
- [x] Define ownership for JS-allocated input bytes, input descriptors, return descriptors, and returned string data. Release JS-owned allocations after each call, including failure paths; preserve V-owned retained state until its owner releases it.
- [x] Validate return pointers and lengths against current memory bounds. Remove the hard coded 16 MiB string return limit unless a separately specified product limit requires it.

## 4. Diagnose and recover

- [x] Distinguish genuine host OOM, other WASM traps, fetch failures, and unknown exports. Include function name, argument byte sizes, and current pages in trap diagnostics.
- [x] Do not invoke a registered fallback after an existing export traps. Test this behavior.
- [x] Evict rejected load promises so a transient load failure can recover at the same URL.

## 5. Verify the supported contract

- [x] Test local and npm V library builds, repeated string calls, a long concatenation expression, and persistent state release in browser WASM.
- [x] Verify `sim_tick('')` and `sim_list('')` and repeated inscripted game calls without loader pre-growth.
- [x] Document the C/Emscripten toolchain, supported V subset, runtime assets, JS/WASM ownership, and genuine OOM behavior.
- [x] Run `openspec validate wasm-no-allocator --strict` and the relevant browser/WASM test suite.
