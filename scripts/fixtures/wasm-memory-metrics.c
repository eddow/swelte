#include <gc/gc.h>

unsigned long swelte_gc_heap_size(void) { return GC_get_heap_size(); }
unsigned long swelte_gc_free_bytes(void) { return GC_get_free_bytes(); }
void swelte_gc_collect(void) { GC_gcollect(); }
