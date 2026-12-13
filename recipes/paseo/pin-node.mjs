// Points the shebang of bin/paseo, `#!/usr/bin/env -S node <options>`, at the
// given Node.js.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const node = process.argv[2];
if (node === undefined) {
  throw new Error("usage: pin-node.mjs <path to node>");
}
const path = join("bin", "paseo");
const script = readFileSync(path, "utf8");
const portable = /^#!\/usr\/bin\/env (-S )?node(?=[ \n])/;
if (!portable.test(script)) {
  throw new Error(
    `${path} starts with an unexpected line: ${script.split("\n")[0]}`,
  );
}
writeFileSync(path, script.replace(portable, () => `#!${node}`));
