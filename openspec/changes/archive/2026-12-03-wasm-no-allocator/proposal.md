# Replace the leaking V WASM backend with V → C → Emscripten

## Why

The pinned V 0.5.2 direct WASM backend emits string allocations without lifetime releases. Its `malloc` only advances a pointer, `free` is a no-op, and memory is never grown by the allocator. A valid V program can therefore compile and pass native tests yet trap on its first browser call. The 600-iteration concatenation repro compiles with the pinned compiler, starts with one 64 KB page, and traps on its first call.

Increasing the initial memory only moves the cliff. The browser build needs memory management that reclaims unreachable transient values and grows capacity as needed, with no Swelte-imposed heap allowance.

## What Changes

- **BREAKING browser build change:** Compile universal V libraries to C using V's C backend, then compile and link that C with Emscripten for frontend WASM. Replace the direct `v -b wasm -os browser` path for both local `#lib/*.v` and universal npm V libraries. This is confined to frontend WASM artifacts; native backend compilation, backend routes, and server deployment keep their existing build path.
- Use a tested GC configuration in the C/Emscripten output. Prove that unreachable temporary allocations are reclaimed under repeated calls and that retained V state remains valid while reachable. If that configuration cannot meet these tests, do not ship a larger-memory substitute.
- Adapt the generated WASM exports, Emscripten runtime initialization, and JS calling boundary. Define ownership and release of JS-owned input and output buffers; avoid retaining them after a call.
- Keep memory growth demand driven. Report genuine host OOM and other traps distinctly, with useful call diagnostics. Remove the hard coded 16 MiB return-string limit unless specified elsewhere.
- Evict rejected module loads for retry. Do not mask a trap in an existing export with a fallback.
- Test the original concatenation repro, repeated bounded calls, persistent state lifecycle, and the inscripted `sim_tick('')` / `sim_list('')` repro in a browser.

## Capabilities

### New Capabilities

- `wasm-library-runtime`: Browser execution of universal V libraries with reclaimable memory, demand-driven capacity, explicit JS/WASM buffer ownership, and diagnosable failures.

### Modified Capabilities

None.

## Impact

`engine/core/src/vite/wasm.ts`, frontend WASM generation in `engine/core/src/vite/plugin.ts`, generated browser stubs, `engine/core/src/sdk.ts`, frontend toolchain setup, WASM tests, and `#lib/*.v` documentation. Only the frontend WASM build gains an Emscripten toolchain dependency and browser runtime assets. Native backend artifacts and their build commands are out of scope. Existing direct-WASM artifacts and their ABI cannot be assumed compatible; the replacement browser build must provide a stable Swelte-facing call contract.

## Evidence and acceptance boundary

The pinned V WASM compiler's `mem.v` states that autofree generation is C-backend-only, and its WASM builtin `string.+` allocates while `free` is a no-op. The C route is a candidate with a test gate, not a proven fix: V documents its C backend's GC behavior, but the selected GC must be built and verified in Emscripten. Success means repeated bounded work does not retain unbounded unreachable allocations; intentional live state survives until released. Linear memory may keep pages for reuse rather than shrink, so the test must measure reusable/reachable heap behavior, not merely `memory.buffer.byteLength`.

Prototype (2026-12-03): pinned V 0.5.2 generated C with `-gc boehm -d no_backtrace -o repro.c repro.v`; Emscripten SDK Docker image `emscripten/emsdk:3.1.69` compiled that C plus V's vendored `thirdparty/libgc/gc.c` with `-O1 -sALLOW_MEMORY_GROWTH=1 --no-entry` and exports `_casefn`, `_first_char`, `_save_state`, `_read_state`, `_clear_state`, and `__vinit`. A temporary compatibility header supplied Linux debugger-root helpers absent in Emscripten. The first attempt exposed a **separate C-backend portability bug**: V's `builtin__vmemcpy` silently skips valid WebAssembly addresses below 64 KB, so strings had the right length but zero bytes. Native V returned `120` for the first byte of the concatenation result; the initial Emscripten build returned `0`. A temporary frontend-only `-d emscripten` branch in the ignored local V installation changed the check to reject null pointers only, while native C output retained the original guard. With that correction, headless Chrome returned `120` before and after 2,000 calls; Node verified the persistent 600-byte state still read as `xxxxxxxx`, and Boehm's heap stayed at 64 KB with reusable free space after collection. The local patch was reverted after the probe: the real build needs a tracked, frontend-only toolchain overlay. Emscripten's default initial heap and maximum still require review against the no-arbitrary-limit requirement.

Reproducible regression (same day): `npm run test:wasm-memory` now compiles with V's `-os wasm32_emscripten` C target and a tracked, exact-shape frontend C transform. The full browser test passes at `-O0`: native V and browser WASM both report first byte `120`; the long expression returns `abcdefghijklmnopqrstuvwxyz`; a 20 MiB allocation grows linear memory on demand; two batches of 2,000 calls keep Boehm's heap at the same size after collection, with reusable free bytes; retained state survives collection and clears. Emscripten is configured with the wasm32 4 GiB maximum. An `-O1` variant corrupted a temporary string after several calls, so optimization remains `-O0` until GC root scanning is understood and tested. This test command supports `SWELTE_V_ROOT` to evaluate a future pinned V version and fails for review when V changes the C guard shape.
