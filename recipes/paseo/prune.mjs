// Drops what paseo's own desktop build drops from its dependencies. Runs in the
// installed @getpaseo/cli directory.
import { readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

function remove(directory, unwanted) {
  const names = readdirSync(directory).filter(unwanted);
  if (names.length === 0) {
    throw new Error(`nothing to prune in ${directory}`);
  }
  for (const name of names) {
    rmSync(join(directory, name), { recursive: true });
  }
}

// Claude Code binaries. Paseo runs the user's own claude from PATH.
remove(
  join("node_modules", "@anthropic-ai"),
  (name) => name.startsWith("claude-agent-sdk-"),
);

const nodePty = join("node_modules", "node-pty");
const platform = `${process.platform}-${process.arch}`;
remove(join(nodePty, "prebuilds"), (name) => name !== platform);
if (process.platform !== "win32") {
  rmSync(join(nodePty, "third_party"), { recursive: true });
}

// Left over from the packages' own builds and tests.
for (
  const leftover of [
    "help-me/fixture",
    "msgpackr-extract/src",
    "node-pty/deps",
    "node-pty/src",
    "pino-pretty/.borp.yaml",
    "pino-pretty/.taprc.yaml",
    "thread-stream/test",
  ]
) {
  rmSync(join("node_modules", leftover), { recursive: true, force: true });
}

// conda-forge's Node.js links glibc, so the musl builds never load.
const extract = join("node_modules", "@msgpackr-extract");
for (const name of readdirSync(extract, { recursive: true })) {
  if (name.endsWith(".musl.node")) {
    rmSync(join(extract, name));
  }
}
