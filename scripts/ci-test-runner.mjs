// Cargo runner for Windows CI. A single stuck test can otherwise consume the
// entire job, hiding the test name and the results of the remaining suites.
import { spawn } from "node:child_process";
import { basename } from "node:path";

const [binary, ...args] = process.argv.slice(2);
const child = spawn(binary, args, { stdio: ["inherit", "pipe", "inherit"] });
const idle = setTimeout(() => {
  console.error(`::error::No test progress for ten minutes in ${basename(binary)}`);
  process.exitCode = 1;
  child.kill();
}, 10 * 60 * 1000);

let pending = "";
child.stdout.setEncoding("utf8");
child.stdout.on("data", (chunk) => {
  process.stdout.write(chunk);
  idle.refresh();
  const lines = (pending + chunk).split("\n");
  pending = lines.pop();
  for (const line of lines) {
    const slow = /^test (.+) has been running for over \d+ seconds/.exec(line);
    if (slow) console.log(`::notice::Slow test in ${basename(binary)} — ${slow[1]}`);
  }
});
child.on("close", (code) => {
  clearTimeout(idle);
  process.exitCode ??= code ?? 1;
});
