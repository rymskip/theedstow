#define FUSE_USE_VERSION 26
#include <fuse.h>

/* Links against libfuse without running: running needs macFUSE installed. */
int main(void) {
  return fuse_version() == 29 ? 0 : 1;
}
