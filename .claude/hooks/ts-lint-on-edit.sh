#!/bin/bash
# PostToolUse hook: lints a TypeScript or JavaScript file after Claude edits it.
# Reads only the edited file and node_modules under CLAUDE_PROJECT_DIR. Writes nothing and uses no network.
# Silent when dependencies are not installed.

input=$(cat)
file_path=$(echo "$input" | jq -r '.tool_input.file_path // ""' 2>/dev/null)

case "$file_path" in *.ts|*.tsx|*.js|*.jsx) ;; *) exit 0 ;; esac
[[ -n "$CLAUDE_PROJECT_DIR" ]] || exit 0
[[ "$file_path" == "$CLAUDE_PROJECT_DIR"/* ]] || exit 0

eslint_bin="$CLAUDE_PROJECT_DIR/node_modules/.bin/eslint"
[[ -x "$eslint_bin" ]] || exit 0

# ESLint 10 dropped the `compact` formatter, so this hook renders `--format json` itself.
raw=$("$eslint_bin" "$file_path" --format json 2>&1); lint_exit=$?
parsed=$(printf '%s' "$raw" | jq -r '
    .[].messages[]
    | "  line \(.line), col \(.column), \(if .severity == 2 then "error" else "warning" end) - \(.message) (\(.ruleId // "core"))"
' 2>/dev/null)
if [[ -n "$parsed" ]]; then
    lint_output="$parsed"
elif printf '%s' "$raw" | jq -e . >/dev/null 2>&1; then
    lint_output=""
else
    lint_output="$raw"
fi

[[ $lint_exit -eq 0 || -z "$lint_output" ]] && exit 0

capped=$(printf '%s' "$lint_output" | head -20)
line_count=$(printf '%s' "$lint_output" | wc -l | tr -d ' ')
[[ "$line_count" -gt 20 ]] && capped="$capped
... ($((line_count - 20)) more lines)"

jq -n --arg ctx "eslint: violations in $(basename "$file_path"):
$capped" '{"hookSpecificOutput":{"hookEventName":"PostToolUse","additionalContext":$ctx}}'
