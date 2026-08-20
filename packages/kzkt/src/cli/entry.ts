/**
 * What `pnpm kzkt` runs, and what `bin/kzkt.js` is a two-line copy of.
 *
 * The split exists because `main.ts` returns an exit code rather than setting
 * one — which is what lets the whole command line be tested in-process instead
 * of by spawning something and reading stdout.
 */
import { run } from "./main";

process.exitCode = run(process.argv.slice(2), (text) => process.stdout.write(text));
