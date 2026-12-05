# Frontend WASM memory regression

Run from the repository root:

```bash
npm run test:wasm-memory
npm run test:wasm-inscripted
```

Requires Docker and headless Chrome (`google-chrome` by default). The script uses
the pinned V installation in `engine/vvm/versions/v0.5.2` and the pinned
`emscripten/emsdk:3.1.69` image. Set `SWELTE_V_ROOT`, `SWELTE_EMSDK_IMAGE`, or
`SWELTE_CHROME` to test another toolchain. The V root must contain `v` and
`thirdparty/libgc/`. This intentionally runs outside the native backend build.
The second command is an optional cross-project check when the sibling
`../inscripted` checkout is present; set `SWELTE_INSCRIPTED_ROOT` if it is
elsewhere. It runs `sim_tick('')`, `sim_list('')`, and twenty further ticks in
Chrome through the SDK without loader pre-growth.

The test first establishes the expected first character with native V. It
then emits C for `wasm32_emscripten`, applies the same checked frontend C
compatibility transform intended for the build pipeline, compiles with Boehm
GC, and runs in Chrome. It exercises both raw exports and the generated
Swelte SDK call boundary. It checks actual string bytes, a long concatenation
expression, a 20 MiB allocation that forces memory growth, two batches of
2,000 temporary string calls, GC heap stabilization, and persistent state
surviving collection and being cleared.

Frontend builds produce an Emscripten ES module (`.js`) beside each `.wasm`.
The SDK loads the module, calls V initialization once, and caches the instance
by Wasm URL. Rejected loads leave the cache so the same URL can be retried.
The Swelte ABI passes `int` and `bool` as 32-bit values and returns `void`
without a value. A V `string` uses a 12-byte descriptor containing its data
pointer, byte length, and finalizer field. String returns take a descriptor
pointer as their first argument. Input bytes are allocated in the V-managed
GC heap because V may retain them. The SDK releases its input descriptors and
return descriptor in `finally`; returned V data is read before that release
and stays under V's ownership. Return bounds use current linear memory size.

The C compiler and Emscripten run only for frontend universal libraries.
Native backend routes and server deployment use the existing V build path.
The build requires the pinned V tree with `thirdparty/libgc/gc.c`, and either
`emcc` on the host or Docker with `emscripten/emsdk:3.1.69`. The browser ABI
supports `string`, `int`, `bool`, and `void`; fallible returns and native
server imports remain outside that boundary. Genuine allocation failure is
reported as OOM; other Wasm runtime failures are reported as traps with the
function name, argument byte counts, and current pages.

The generated-C guard check is deliberately exact. If a new V version changes
or removes the low-address guards, the test fails and requires review of the
transform. Update the transform only after the browser correctness and memory
checks pass with the new compiler.

The current verified configuration uses `-O0`. A preliminary `-O1` build
corrupted a temporary string after several calls, so changing optimization
requires rerunning this test and investigating GC root scanning first. The
Emscripten build uses demand-driven growth and the full 4 GiB wasm32 maximum;
that maximum is the address-space limit, not a Swelte heap allowance. Linear
memory may retain pages after GC; the test checks Boehm heap reuse instead of
requiring `memory.buffer` to shrink.
