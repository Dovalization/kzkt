/** What `kzkt help <command>` prints. An option line starts with `  --`, one for each flag. */
export const COMMAND_HELP: ReadonlyMap<string, string> = new Map([
  [
    "check",
    `kzkt check [paths…]

Solves each design and reports what the
rules say. Exits 1 when an issue is at or
above failOn.

  --format human|sarif|github
      github under GitHub Actions
  --fail-on error|warn|never
      default: error, or kzkt.config.yaml

kzkt explain <id> says what an issue means.
`,
  ],
  [
    "diff",
    `kzkt diff <base> [paths…]

Says what changed, against the same paths
under <base>. It never fails a build: check
is the command with a verdict.

  --format human|markdown
      markdown under GitHub Actions

<base> is a directory, not a git ref:
git worktree add ../base origin/main
`,
  ],
  [
    "solve",
    `kzkt solve [paths…]

Solves each design and prints its figures,
at the workload that the design declares.
It also says at what traffic a node first
breaks, which takes more solves.

The text is for people, and its layout can
change between versions. A program reads
kzkt check --format sarif.
`,
  ],
  [
    "explain",
    `kzkt explain [id]

Says what an issue means. With no id, it
lists them. A title, or a part of an id or
of a title, works too.
`,
  ],
  [
    "fmt",
    `kzkt fmt [paths…]

Writes each design in its canonical form.

  --check
      report what would change, write nothing
`,
  ],
  [
    "version",
    `kzkt version

Prints the versions of kzkt, the registry
and the rules.
`,
  ],
  [
    "help",
    `kzkt help [command]

Says what a command does. With no command,
it lists them.
`,
  ],
]);
