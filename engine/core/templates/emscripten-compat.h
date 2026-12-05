// V 0.5.2 emits Linux debugger-root hooks even for wasm32_emscripten C output.
// Those hooks inspect /proc and native ELF data bounds; neither applies here.
// Boehm scans the wasm stack and static roots through its Emscripten port.
#include <signal.h>
static inline int v__gc_debugger_present_linux(void) { return 0; }
static inline int v__gc_can_register_main_data_roots_linux(void) { return 0; }
static inline void v__gc_register_main_data_roots_linux(void) {}
