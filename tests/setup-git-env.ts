/**
 * A commit from a linked worktree runs the pre-commit hook with `GIT_DIR` and an absolute
 * `GIT_INDEX_FILE` set, and a child `git` inherits them. A test's `git init` then writes
 * `core.bare = true` into the shared `.git/config` and overwrites the committing worktree's
 * index. No test may reach the repository it runs in, so every `GIT_*` variable goes first.
 */
for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) delete process.env[name];
}
