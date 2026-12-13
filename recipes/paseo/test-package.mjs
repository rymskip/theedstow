// A terminal that opens without delivering output is how node-pty fails on a
// runtime that does not support it.
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";

const windows = process.platform === "win32";
const cli = join(
  process.env.PREFIX,
  ...(windows ? [] : ["lib"]),
  "node_modules",
  "@getpaseo",
  "cli",
);

const anthropic = readdirSync(join(cli, "node_modules", "@anthropic-ai"));
const binaries = anthropic.filter((name) =>
  name.startsWith("claude-agent-sdk-")
);
if (!anthropic.includes("claude-agent-sdk") || binaries.length > 0) {
  throw new Error(`unexpected @anthropic-ai packages: ${anthropic.join(", ")}`);
}

const require = createRequire(join(cli, "package.json"));
const serverRequire = createRequire(
  join(cli, "node_modules", "@getpaseo", "server", "package.json"),
);
serverRequire("sherpa-onnx-node");
await serverRequire("esbuild").transform("const answer: number = 42", {
  loader: "ts",
});

const [shell, args] = windows
  ? ["cmd.exe", ["/c", "echo terminal-works"]]
  : ["/bin/sh", ["-c", "echo terminal-works"]];
const terminal = require("node-pty").spawn(shell, args, { cols: 80, rows: 24 });
let output = "";
terminal.onData((data) => {
  output += data;
});
const timeout = setTimeout(() => {
  console.error(`no exit from the terminal, output: ${JSON.stringify(output)}`);
  process.exit(1);
}, 30_000);
terminal.onExit(({ exitCode }) => {
  clearTimeout(timeout);
  if (exitCode !== 0 || !output.includes("terminal-works")) {
    console.error(`exit code ${exitCode}, output: ${JSON.stringify(output)}`);
    process.exit(1);
  }
  console.log("terminal output received");
  process.exit(0);
});
