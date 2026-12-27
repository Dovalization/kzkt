import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import ts from "typescript";
import { z } from "zod";

/**
 * The project-specific style checker, ported from an earlier project.
 *
 * It covers the rules in `code-style.md` that are too semantic for stock
 * ESLint — shapes and conventions rather than syntax. ESLint keeps everything
 * it can already express: import boundaries, no `let`, no `any`, no non-null
 * assertions, type-only imports, import order.
 *
 * The earlier project's `CT` family (badge and module catalogs) has no analogue
 * here and was dropped rather than carried as dead code. `BD` was rewritten: the
 * original fenced Studio and Supabase, whereas the boundary that matters here is
 * the server/client one that ESLint structurally cannot see, because it depends
 * on whether a file carries a `"use client"` directive.
 *
 * ---
 *
 * ## Before adding a rule: do not encode a proxy
 *
 * Six rules here shipped testing something *correlated with* the violation
 * instead of the violation, and every one of them flagged correct code:
 *
 *   RC004  "has a `<form>`"          for "is a real form"
 *   CS004  "is named `ok`"           for "uses the competing Result shape"
 *   CS005  "starts with Load"        for "restates the line below"
 *   CS009  "is a numeric literal"    for "is an unexplained duration"
 *   ZD001  "calls `.json()`"         for "consumes JSON unparsed"
 *   ST003  "file mentions useTransition" for "this component uses it"
 *
 * The tell is the same every time: the *fixed* version trips the rule as
 * loudly as the broken one. `Payload.parse(await response.json())` still calls
 * `.json()`; a comment explaining why still starts with "Load".
 *
 * ST003 is the variant worth naming separately, because it failed the other
 * way. A proxy in an *exemption* does not cry wolf — it goes quiet, and one
 * component adopting `useTransition` excused every sibling in the file. Silent
 * is the harder failure to notice, so check the escape hatches too, not only
 * the predicates.
 *
 * A false positive is not the smaller failure. A rule that fires on correct
 * code gets worked around — renamed, restructured, or disabled — and takes the
 * rest of the checker's credibility with it. CS004 was silenced by renaming a
 * function that was already right.
 *
 * So: write the predicate against the thing itself. When that is genuinely not
 * expressible, prefer a rule that misses over one that cries wolf, and say so
 * in the comment. Then add both cases to
 * `check-code-style.false-positives.test.ts` — the correct construct *and* the
 * wrong one it resembles, because a rule that fires on neither is as broken as
 * one that fires on both.
 */
const RULE_FAMILIES = ["CS", "RC", "PR", "ST", "NX", "ZD", "AX", "BD", "PU"] as const;
const SEVERITIES = ["error", "warn", "info"] as const;

type RuleFamily = (typeof RULE_FAMILIES)[number];
type Severity = (typeof SEVERITIES)[number];
type OutputFormat = "text" | "json";

export interface Finding {
  ruleId: string;
  severity: Severity;
  path: string;
  line?: number;
  message: string;
  context?: Record<string, unknown>;
  /** The name that a legacy entry lists. A rule that sets none is listed by file. */
  legacyKey?: string;
}

interface SourceFile {
  path: string;
  absolutePath: string;
  content: string;
  lines: string[];
  ast: ts.SourceFile;
}

interface CheckContext {
  repoRoot: string;
  sourceFiles: SourceFile[];
}

interface Rule {
  id: string;
  family: RuleFamily;
  description: string;
  run: (context: CheckContext) => Finding[];
}

interface RunOptions {
  repoRoot: string;
  families?: Set<RuleFamily>;
  paths?: string[];
}

interface CliOptions {
  format: OutputFormat;
  failOnWarn: boolean;
  /**
   * Print nothing when nothing is failing. The pre-commit hook uses this: a
   * standing legacy entry printed on every single commit stops being a
   * reminder and becomes wallpaper. `pnpm check:style-rules` stays verbose, so
   * the debt is one command away rather than hidden.
   */
  quiet: boolean;
  pruneLegacy: boolean;
  families: Set<RuleFamily>;
  paths: string[];
}

const SOURCE_EXTENSIONS = new Set([".ts", ".tsx"]);
const EXCLUDED_DIRECTORIES = new Set([
  ".git",
  ".next",
  ".claude",
  ".codex",
  "node_modules",
  "dist",
  "test-results",
  "playwright-report",
]);

const ROUTE_HANDLER_NAMES = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);

/**
 * Modules that must never reach a client bundle. `import "server-only"` turns
 * that into a build error rather than a lint one, which is the stronger gate —
 * BD002 only checks that the marker is present.
 *
 * `prisma.ts` is on the list because it holds the connection, and it is
 * imported by `auth.ts`, which is one prop away from a Client Component at all
 * times.
 *
 * `env.ts` came OFF the list deliberately: a component needs `NODE_ENV`, and
 * the alternative was threading a boolean down from the page for it. What keeps
 * that safe is not this marker but the parse — it names each variable as a
 * member, and a bundler substitutes nothing but `NODE_ENV` and `NEXT_PUBLIC_*`
 * into a client bundle, so the secrets are absent there rather than guarded.
 * `env.ts` says the same thing at more length.
 */
/**
 * The modules allowed to call `.json()` without parsing on the same line.
 *
 * **The qualification is structural, not a favour**: a module belongs here only
 * if it hands the body out as `unknown`, so the type system forces its caller
 * to narrow — and the only narrowing tool in this codebase is Zod. The parse
 * still happens; it happens one module up, where the schemas live.
 *
 * It used to be one path, `src/lib/http-json.ts`, and **that file has not
 * existed for some time** — an exemption whose subject is gone exempts nothing
 * and reads as though it protects something. Same failure as a glob matching
 * nothing, and found the same way: by adding the first new entry in a year.
 */
const JSON_BOUNDARY_MODULES = new Set<string>([
  "src/git-provider/storage/github/client.ts",
  "src/git-provider/storage/gitlab/client.ts",
]);

/**
 * Holds a Git provider credential or calls out to the network. The fence
 * exempts every context's `storage/` folder from purity; nothing there makes
 * the marker mandatory, so BD002 does.
 *
 * **Four of these named files that no longer existed**, found at Phase 43:
 * `shared/infra/prisma.ts` went with the database at Phase 36, `port-for.ts`
 * was renamed `provider-port.ts`, and `read-design.ts`/`write-design.ts` went
 * when Phase 39.5 made a design's reads and writes git's job. So half this
 * check was pointed at nothing while reading as enforced — the failure
 * `CLAUDE.md` records about a glob that matches nothing, inside the checker
 * that exists to catch it. `BD003` below is the guard that stops it recurring.
 */
/**
 * The modules that may call the plain `solve`. Each other module calls `solveWithRetryStorm`, which
 * gives the state that a person reads. The ladder asks for one start on purpose and reads the two
 * starts together, with the same test.
 */
const PLAIN_SOLVE_MODULES = new Set<string>(["packages/kzkt/src/simulation/traffic-sweep.ts"]);

function plainSolveImportFindings(file: SourceFile): Finding[] {
  const isAllowed =
    PLAIN_SOLVE_MODULES.has(file.path) ||
    file.path.startsWith("packages/kzkt/src/simulation/solver/") ||
    isTestOrStoryFile(file);
  if (isAllowed) return [];

  return walkAst(file).flatMap((node) => {
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return [];
    const isSolverModule = /(?:^|\/)solver(?:\/index)?$/.test(node.moduleSpecifier.text);
    const bindings = node.importClause?.namedBindings;
    const importsPlainSolve =
      isSolverModule &&
      bindings !== undefined &&
      ts.isNamedImports(bindings) &&
      bindings.elements.some((element) => (element.propertyName ?? element.name).text === "solve");
    if (!importsPlainSolve) return [];

    return [
      finding({
        ruleId: "BD005",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message:
          "Call `solveWithRetryStorm`: it gives the state that a person reads, a retry storm included. Only the ladder calls the plain `solve`.",
      }),
    ];
  });
}

/** The one module that reads `process.env`. Each other module destructures its `env`. */
const ENV_MODULE = "src/shared/infra/env.ts";

function environmentReadFindings(file: SourceFile): Finding[] {
  if (!file.path.startsWith("src/") || file.path === ENV_MODULE || isTestOrStoryFile(file))
    return [];

  return walkAst(file).flatMap((node) => {
    const isProcessEnv =
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === "process" &&
      node.name.text === "env";
    if (!isProcessEnv) return [];

    return [
      finding({
        ruleId: "BD004",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message: `Read the environment through \`env\` from \`${ENV_MODULE}\`, which parses it once at import.`,
      }),
    ];
  });
}

const SERVER_ONLY_MODULES = new Set<string>([
  "src/git-provider/storage/github/client.ts",
  "src/git-provider/storage/github/adapter.ts",
  "src/git-provider/storage/gitlab/client.ts",
  "src/git-provider/storage/gitlab/adapter.ts",
  "src/git-provider/storage/git-provider-port.ts",
  "src/git-provider/storage/read-connection-standing.ts",
  "src/git-provider/storage/credential-exchange.ts",
  "src/git-provider/storage/connections.ts",
]);
/**
 * Raised from 500 once `simulation/solver/`'s 17-file split proved the
 * opposite failure mode: forcing every coherent story (the fixed point —
 * index, walk, iterate — end to end) into 500-line pieces produced more
 * files than a reader could hold a map of, not fewer things to understand.
 * Still real — it stops a file growing without limit — just sized for "one
 * concept, told completely" rather than for the smallest chunk that fits.
 */
const FILE_LINE_BUDGET = 1000;
const FUNCTION_LINE_BUDGET = 400;
const MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * ST001's one deliberate exception. `solve()` reads the whole document — any
 * command can change the numbers — so there is no narrower slice to select;
 * see the file's own header comment. Named here, in the open, rather than an
 * inline disable ST001 has no mechanism for.
 */
const WHOLE_DESIGN_SUBSCRIBERS = new Set<string>(["src/components/canvas/solution-provider.tsx"]);

function toPosixPath(filePath: string): string {
  return filePath.split(path.sep).join("/");
}

function relativePath(repoRoot: string, absolutePath: string): string {
  return toPosixPath(path.relative(repoRoot, absolutePath));
}

function readSourceFile(repoRoot: string, absolutePath: string): SourceFile {
  const content = readFileSync(absolutePath, "utf-8");
  const scriptKind = path.extname(absolutePath) === ".tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const relative = relativePath(repoRoot, absolutePath);
  return {
    path: relative,
    absolutePath,
    content,
    lines: content.split(/\r?\n/),
    ast: ts.createSourceFile(relative, content, ts.ScriptTarget.Latest, true, scriptKind),
  };
}

function walkSourceFiles(repoRoot: string, roots: string[]): SourceFile[] {
  function walk(absolutePath: string): SourceFile[] {
    const stats = statSync(absolutePath);

    if (stats.isDirectory()) {
      const name = path.basename(absolutePath);
      if (EXCLUDED_DIRECTORIES.has(name)) return [];

      return readdirSync(absolutePath)
        .sort()
        .flatMap((entry) => walk(path.join(absolutePath, entry)));
    }

    if (!stats.isFile() || !SOURCE_EXTENSIONS.has(path.extname(absolutePath))) return [];
    return [readSourceFile(repoRoot, absolutePath)];
  }

  return roots
    .map((root) => path.resolve(repoRoot, root))
    .filter((root) => existsSync(root))
    .flatMap(walk);
}

function sourceFilesForOptions(repoRoot: string, paths: string[]): SourceFile[] {
  // BOTH trees, and the default was `src` alone until 2026-08-25 — so
  // `pnpm check` reported "No code-style findings" while fifteen errors sat in
  // the engine, which is the half that ships publicly under Apache-2.0. A
  // default that silently covers less than the repo is the "glob that matches
  // nothing" failure wearing a different hat.
  if (paths.length === 0) return walkSourceFiles(repoRoot, ["src", "packages/kzkt/src"]);

  return paths
    .map((inputPath) => path.resolve(repoRoot, inputPath))
    .filter((absolutePath) => existsSync(absolutePath))
    .flatMap((absolutePath) =>
      statSync(absolutePath).isDirectory()
        ? walkSourceFiles(repoRoot, [relativePath(repoRoot, absolutePath)])
        : [readSourceFile(repoRoot, absolutePath)],
    );
}

function finding(input: Finding): Finding {
  return input;
}

/**
 * Prose is not code.
 *
 * The line-regex rules below match source text, and a doc comment explaining
 * why something is forbidden reads exactly like the thing it forbids. The
 * sentence "any difference in output is attributable to a difference in input"
 * tripped CS001 on `: any` — a false positive of the worst kind, because the
 * comment was correct and the fix would have been to make the writing worse.
 *
 * Comment *lines* are where prose lives, so skipping them is enough; a trailing
 * comment after real code stays in scope, which is the safe direction to err.
 */
function isCommentLine(line: string): boolean {
  return /^\s*(?:\/\/|\/\*|\*)/.test(line);
}

/**
 * Scans every line, comments included. Only for rules whose subject *is* the
 * comment — CS003 and CS005. Everything else wants `lineFindings`.
 */
function anyLineFindings(
  file: SourceFile,
  ruleId: string,
  severity: Severity,
  predicate: (line: string) => boolean,
  message: string,
): Finding[] {
  return file.lines.flatMap((line, index) =>
    predicate(line)
      ? [
          finding({
            ruleId,
            severity,
            path: file.path,
            line: index + 1,
            message,
          }),
        ]
      : [],
  );
}

/** Scans code lines only. The default — see `isCommentLine`. */
function lineFindings(
  file: SourceFile,
  ruleId: string,
  severity: Severity,
  predicate: (line: string) => boolean,
  message: string,
): Finding[] {
  return anyLineFindings(
    file,
    ruleId,
    severity,
    (line) => !isCommentLine(line) && predicate(line),
    message,
  );
}

function lineForText(file: SourceFile, text: string): number | undefined {
  const index = file.lines.findIndex((line) => line.includes(text));
  return index >= 0 ? index + 1 : undefined;
}

function lineForNode(file: SourceFile, node: ts.Node): number {
  return file.ast.getLineAndCharacterOfPosition(node.getStart(file.ast)).line + 1;
}

function nodeEndLine(file: SourceFile, node: ts.Node): number {
  return file.ast.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
}

const nodesOfFile = new WeakMap<SourceFile, readonly ts.Node[]>();

const collectNodes = (file: SourceFile, node: ts.Node): readonly ts.Node[] => [
  node,
  ...node.getChildren(file.ast).flatMap((child) => collectNodes(file, child)),
];

/**
 * Every node under `node`, the node first and then each child's subtree. The walk of a
 * whole file is made once and kept, because 25 rules read it and a recursive generator
 * costs more than the checks that it feeds.
 */
function walkAst(file: SourceFile, node: ts.Node = file.ast): readonly ts.Node[] {
  if (node !== file.ast) return collectNodes(file, node);
  const kept = nodesOfFile.get(file);
  if (kept !== undefined) return kept;
  const nodes = collectNodes(file, node);
  nodesOfFile.set(file, nodes);
  return nodes;
}

function hasExportModifier(node: ts.Node): boolean {
  return ts.canHaveModifiers(node)
    ? (ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) ??
        false)
    : false;
}

function isTopLevelStatement(node: ts.Node): boolean {
  return node.parent?.kind === ts.SyntaxKind.SourceFile;
}

function propertyNameText(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))
    return name.text;
  return null;
}

function isNamedType(typeNode: ts.TypeNode, expectedName: string): boolean {
  const text = typeNode.getText().replace(/\s+/g, "");
  return (
    text === expectedName ||
    text.startsWith(`${expectedName}<`) ||
    text === `Readonly<${expectedName}>` ||
    text.startsWith(`Readonly<${expectedName}<`)
  );
}

function isInlinePropsType(typeNode: ts.TypeNode): boolean {
  return ts.isTypeLiteralNode(typeNode) || ts.isIntersectionTypeNode(typeNode);
}

function isRouteFile(file: SourceFile): boolean {
  return /\/(?:page|layout|route|loading|error|not-found)\.tsx?$/.test(file.path);
}

function isTestOrStoryFile(file: SourceFile): boolean {
  return (
    /\.test\.[tj]sx?$/.test(file.path) ||
    /\.stories\.[tj]sx?$/.test(file.path) ||
    file.path.startsWith("src/stories/")
  );
}

function isComponentName(name: string): boolean {
  return /^[A-Z]/.test(name) && !ROUTE_HANDLER_NAMES.has(name);
}

function isUseClientFile(file: SourceFile): boolean {
  return file.ast.statements.some(
    (statement) =>
      ts.isExpressionStatement(statement) &&
      ts.isStringLiteral(statement.expression) &&
      statement.expression.text === "use client",
  );
}

function isRouteHandlerFunction(file: SourceFile, name: string): boolean {
  return file.path.endsWith("/route.ts") || ROUTE_HANDLER_NAMES.has(name);
}

function isExportedNonComponentFunction(file: SourceFile, node: ts.FunctionDeclaration): boolean {
  const name = node.name?.text;
  if (!name || !hasExportModifier(node)) return false;
  if (isComponentName(name)) return false;
  if (isRouteHandlerFunction(file, name)) return false;
  return true;
}

function isBooleanLiteral(node: ts.Node): boolean {
  return node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword;
}

function expressionName(node: ts.Expression): string {
  return node.getText().replace(/\s+/g, "");
}

function isBooleanCallName(name: string): boolean {
  return (
    isPredicateBooleanName(name) ||
    ["includes", "some", "every", "has", "startsWith", "endsWith", "test"].includes(name)
  );
}

function isBooleanishExpression(node: ts.Expression): boolean {
  if (isBooleanLiteral(node)) return true;
  if (ts.isParenthesizedExpression(node)) return isBooleanishExpression(node.expression);
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.ExclamationToken)
    return true;
  if (ts.isBinaryExpression(node)) {
    if (
      node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken
    ) {
      return isBooleanishExpression(node.left) && isBooleanishExpression(node.right);
    }

    const comparisonOperators = new Set([
      ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsEqualsToken,
      ts.SyntaxKind.EqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,
      ts.SyntaxKind.GreaterThanToken,
      ts.SyntaxKind.GreaterThanEqualsToken,
      ts.SyntaxKind.LessThanToken,
      ts.SyntaxKind.LessThanEqualsToken,
      ts.SyntaxKind.InKeyword,
      ts.SyntaxKind.InstanceOfKeyword,
    ]);
    return comparisonOperators.has(node.operatorToken.kind);
  }
  if (ts.isCallExpression(node)) {
    const expression = node.expression;
    if (ts.isIdentifier(expression)) return isBooleanCallName(expression.text);
    if (ts.isPropertyAccessExpression(expression)) return isBooleanCallName(expression.name.text);
  }
  return false;
}

function isJsxNode(node: ts.Node): boolean {
  if (ts.isParenthesizedExpression(node)) return isJsxNode(node.expression);
  return ts.isJsxElement(node) || ts.isJsxFragment(node) || ts.isJsxSelfClosingElement(node);
}

function conditionTermCount(node: ts.Expression): number {
  if (ts.isParenthesizedExpression(node)) return conditionTermCount(node.expression);
  if (
    ts.isBinaryExpression(node) &&
    (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  ) {
    const rightCount = isJsxNode(node.right) ? 0 : conditionTermCount(node.right);
    return conditionTermCount(node.left) + rightCount;
  }
  return 1;
}

function isSetterCall(node: ts.Node, setterName?: string): boolean {
  if (!ts.isCallExpression(node) || !ts.isIdentifier(node.expression)) return false;
  if (!/^set[A-Z]/.test(node.expression.text)) return false;
  return setterName ? node.expression.text === setterName : true;
}

function hasNodeMatching(node: ts.Node, predicate: (child: ts.Node) => boolean): boolean {
  if (predicate(node)) return true;
  return node.getChildren().some((child) => hasNodeMatching(child, predicate));
}

function jsxTagNameText(tagName: ts.JsxTagNameExpression): string {
  if (ts.isIdentifier(tagName)) return tagName.text;
  return tagName.getText();
}

function jsxAttributeName(attribute: ts.JsxAttributeLike): string | null {
  if (!ts.isJsxAttribute(attribute)) return null;
  return ts.isIdentifier(attribute.name) ? attribute.name.text : attribute.name.getText();
}

function jsxAttributes(node: ts.JsxOpeningLikeElement): ts.JsxAttribute[] {
  return node.attributes.properties.filter(ts.isJsxAttribute);
}

function hasJsxAttribute(node: ts.JsxOpeningLikeElement, name: string): boolean {
  return jsxAttributes(node).some((attribute) => jsxAttributeName(attribute) === name);
}

function jsxStringAttributeValue(node: ts.JsxOpeningLikeElement, name: string): string | undefined {
  const attribute = jsxAttributes(node).find((item) => jsxAttributeName(item) === name);
  if (!attribute?.initializer || !ts.isStringLiteral(attribute.initializer)) return undefined;
  return attribute.initializer.text;
}

function isJsxOpeningLikeElement(node: ts.Node): node is ts.JsxOpeningLikeElement {
  return ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node);
}

function exportedArrowComponentFindings(file: SourceFile): Finding[] {
  return file.lines.flatMap((line, index) => {
    if (!/^\s*export\s+const\s+[A-Z]\w+\s*(?::[^=]+)?=/.test(line)) return [];

    const declarationWindow = file.lines.slice(index, index + 6).join("\n");
    if (!/=>/.test(declarationWindow)) return [];

    return [
      finding({
        ruleId: "RC001",
        severity: "error",
        path: file.path,
        line: index + 1,
        message:
          "Exported React components should be declared with `export function ComponentName(...)`.",
      }),
    ];
  });
}

function reactNamespaceFindings(file: SourceFile): Finding[] {
  return lineFindings(
    file,
    "RC009",
    "error",
    (line) =>
      /\bReact\./.test(line) ||
      /import\s+(?:\*\s+as\s+React|type\s+React)\s+from\s+"react"/.test(line),
    "Import React values and types by name instead of using the `React.` namespace.",
  );
}

function exportedComponentPropsFindings(file: SourceFile): Finding[] {
  if (isRouteFile(file) || file.path.startsWith("src/components/ui/")) return [];

  return walkAst(file).flatMap((node) => {
    if (!ts.isFunctionDeclaration(node) || !node.name || !hasExportModifier(node)) return [];
    const componentName = node.name.text;
    if (!/^[A-Z]/.test(componentName)) return [];

    const firstParam = node.parameters[0];
    if (!firstParam?.type) return [];

    const expectedName = `${componentName}Props`;
    if (isNamedType(firstParam.type, expectedName)) return [];

    return [
      finding({
        ruleId: "RC003",
        severity: "error",
        path: file.path,
        line: lineForNode(file, firstParam),
        message: `Exported component props should be named \`${expectedName}\`, not inline or shared loosely.`,
      }),
    ];
  });
}

function isPropsShape(node: ts.Node): node is ts.InterfaceDeclaration | ts.TypeAliasDeclaration {
  const name =
    ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) ? node.name.text : "";
  return name.endsWith("Props");
}

function propMembers(
  node: ts.InterfaceDeclaration | ts.TypeAliasDeclaration,
): ts.PropertySignature[] {
  if (ts.isInterfaceDeclaration(node)) return node.members.filter(ts.isPropertySignature);
  if (ts.isTypeLiteralNode(node.type)) return node.type.members.filter(ts.isPropertySignature);
  return [];
}

function isVoidCallback(typeNode: ts.TypeNode | undefined): boolean {
  if (!typeNode || !ts.isFunctionTypeNode(typeNode)) return false;
  const returnType = typeNode.type?.getText().replace(/\s+/g, "");
  return returnType === "void" || returnType === "Promise<void>";
}

function isBooleanType(typeNode: ts.TypeNode | undefined): boolean {
  return typeNode?.kind === ts.SyntaxKind.BooleanKeyword;
}

/**
 * Predicate-shaped: an auxiliary (`isReady`, `hasRun`, `canEdit`) or one of the
 * third-person verbs below (`showsLabel`, `scalesWithTraffic`).
 *
 * A closed list of verbs looks like the whitelist-for-a-shape proxy this
 * checker has been caught on six times, and it is not. Generalising it to the
 * structure — a word ending in `s` followed by a second word — was tried and
 * reverted, because English marks a plural noun and a third-person verb
 * identically. `nodePorts` matched it, so `nodePorts(node, side)` was read as
 * boolean-returning via `isBooleanCallName`, and `const keys = nodePorts(...)`
 * became a false positive in a rule path the change was not even aimed at.
 *
 * The distinction worth keeping: the earlier six proxies each had a real
 * structural fact underneath that the rule was declining to look at — whether a
 * comment restates the line below it, whether a file declares `success:`.
 * "Is this word a verb" has no such fact. It is lexical, so a list is the
 * honest encoding, and its failure mode is the safe one: an unlisted verb
 * reports loudly and costs one line here, where a loose structural test goes
 * quiet on whole families of name.
 */
function isPredicateBooleanName(name: string): boolean {
  // `scales` but not `scale`: the bare imperative made `scaleAt` read as a
  // predicate, so `const scale = projector.scaleAt(p)` — a number — became a
  // boolean local with a bad name. Only the third-person form belongs here.
  return /^(is|has|can|should|was|were|did|does|shows|show|allows|allow|enables|enable|scales|waits)[A-Z]/.test(
    name,
  );
}

const BOOLEAN_PROP_EXCEPTIONS = new Set([
  "active",
  "approved",
  "checked",
  "collapsed",
  "committed",
  "correct",
  "disabled",
  "expanded",
  "focusMode",
  "hidden",
  "invalid",
  "loading",
  "open",
  "passed",
  "pending",
  "published",
  "readOnly",
  "required",
  "selected",
  "valid",
]);
const BOOLEAN_LOCAL_EXCEPTIONS = new Set(
  Array.from(BOOLEAN_PROP_EXCEPTIONS).filter((name) => !["invalid", "valid"].includes(name)),
);

function propsSignatureFindings(file: SourceFile): Finding[] {
  return walkAst(file).flatMap((node) => {
    if (!isPropsShape(node)) return [];

    return propMembers(node).flatMap((member) => {
      const name = propertyNameText(member.name);
      if (!name) return [];

      const callbackFinding =
        isVoidCallback(member.type) && !/^on[A-Z]/.test(name)
          ? [
              finding({
                ruleId: "PR001",
                severity: "error" as const,
                path: file.path,
                line: lineForNode(file, member),
                message: `Void callback prop \`${name}\` should be named \`onEvent\`.`,
              }),
            ]
          : [];

      const booleanFinding =
        isBooleanType(member.type) &&
        !isPredicateBooleanName(name) &&
        !BOOLEAN_PROP_EXCEPTIONS.has(name)
          ? [
              finding({
                ruleId: "PR002",
                severity: "error" as const,
                path: file.path,
                line: lineForNode(file, member),
                message: `Boolean prop \`${name}\` should read like a predicate unless it mirrors an API or UI primitive.`,
              }),
            ]
          : [];

      return [...callbackFinding, ...booleanFinding];
    });
  });
}

function localBooleanNameFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || !node.initializer)
      return [];

    const name = node.name.text;
    const isBoolean =
      node.type?.kind === ts.SyntaxKind.BooleanKeyword || isBooleanishExpression(node.initializer);
    if (!isBoolean || isPredicateBooleanName(name) || BOOLEAN_LOCAL_EXCEPTIONS.has(name)) return [];

    return [
      finding({
        ruleId: "PR003",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message: `Boolean local \`${name}\` should use a predicate-shaped name.`,
      }),
    ];
  });
}

function functionNameOf(node: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isMethodDeclaration(node))
    return node.name && ts.isIdentifier(node.name) ? node.name.text : undefined;
  if (!ts.isArrowFunction(node) && !ts.isFunctionExpression(node)) return undefined;
  const holder = node.parent;
  const isNamedHolder =
    (ts.isVariableDeclaration(holder) || ts.isPropertyAssignment(holder)) &&
    ts.isIdentifier(holder.name);
  return isNamedHolder ? holder.name.text : undefined;
}

/** A legacy key that survives an edit above the node. Outside any function it is `(module)`. */
function enclosingFunctionName(node: ts.Node): string {
  const named = ts.findAncestor(node.parent, (ancestor) => functionNameOf(ancestor) !== undefined);
  return (named && functionNameOf(named)) ?? "(module)";
}

/**
 * The condition that PR004 names at three terms or more: a JSX expression, each `if`,
 * `while` and ternary. A returned boolean is not one, because the name of its
 * function names it. A ternary inside a `return` is one.
 */
function branchCondition(node: ts.Node): ts.Expression | undefined {
  if (ts.isJsxExpression(node))
    return node.expression && ts.isBinaryExpression(node.expression) ? node.expression : undefined;
  if (ts.isIfStatement(node) || ts.isWhileStatement(node)) return node.expression;
  if (ts.isConditionalExpression(node)) return node.condition;
  return undefined;
}

function complexConditionFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    const condition = branchCondition(node);
    if (!condition || conditionTermCount(condition) < 3) return [];

    return [
      finding({
        ruleId: "PR004",
        severity: "error",
        path: file.path,
        line: lineForNode(file, condition),
        message: ts.isJsxExpression(node)
          ? "Extract complex JSX conditions into a semantic boolean before rendering."
          : "Name a condition of three terms or more in a boolean before it branches.",
        legacyKey: enclosingFunctionName(condition),
      }),
    ];
  });
}

function inlineCallbackFindings(file: SourceFile): Finding[] {
  if (!file.path.endsWith(".tsx") || isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (!ts.isJsxAttribute(node)) return [];
    const attributeName = jsxAttributeName(node);
    if (!attributeName || !/^on[A-Z]/.test(attributeName)) return [];
    if (!node.initializer || !ts.isJsxExpression(node.initializer)) return [];

    const expression = node.initializer.expression;
    if (!expression || (!ts.isArrowFunction(expression) && !ts.isFunctionExpression(expression))) {
      return [];
    }

    const hasMultiStatementBody =
      ts.isBlock(expression.body) && expression.body.statements.length > 1;
    const hasInlineAwait = hasNodeMatching(expression.body, ts.isAwaitExpression);
    const hasInlineBranch = hasNodeMatching(
      expression.body,
      (child) =>
        ts.isIfStatement(child) || ts.isSwitchStatement(child) || ts.isConditionalExpression(child),
    );

    if (!hasMultiStatementBody && !hasInlineAwait && !hasInlineBranch) return [];

    return [
      finding({
        ruleId: "PR005",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message: "Extract branching, async, or multi-statement JSX callbacks into a named handler.",
      }),
    ];
  });
}

/** `cn(…)` builds the class list, which is the value of `className`, so it stays in the prop. */
const PROP_CALLS_THAT_ARE_THE_VALUE = new Set(["cn"]);

function isCallToName(expression: ts.Expression): boolean {
  const called = ts.isAwaitExpression(expression) ? expression.expression : expression;
  if (!ts.isCallExpression(called)) return false;
  return !(
    ts.isIdentifier(called.expression) && PROP_CALLS_THAT_ARE_THE_VALUE.has(called.expression.text)
  );
}

function propCallFindings(file: SourceFile): Finding[] {
  if (!file.path.endsWith(".tsx") || isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (!ts.isJsxAttribute(node)) return [];
    if (!node.initializer || !ts.isJsxExpression(node.initializer)) return [];
    const expression = node.initializer.expression;
    if (!expression || !isCallToName(expression)) return [];

    return [
      finding({
        ruleId: "PR006",
        severity: "error",
        path: file.path,
        line: lineForNode(file, expression),
        message: `\`${jsxAttributeName(node) ?? "a prop"}\` calls a function. Give the value a name on its own line, then pass the name.`,
        legacyKey: enclosingFunctionName(node),
      }),
    ];
  });
}

function exportedInlineParamTypeFindings(file: SourceFile): Finding[] {
  return walkAst(file).flatMap((node) => {
    if (!ts.isFunctionDeclaration(node) || !isExportedNonComponentFunction(file, node)) return [];

    return node.parameters.flatMap((parameter) =>
      parameter.type && isInlinePropsType(parameter.type)
        ? [
            finding({
              ruleId: "CS006",
              severity: "error" as const,
              path: file.path,
              line: lineForNode(file, parameter),
              message:
                "Exported functions and hooks should use a named parameter type, not an inline object type.",
            }),
          ]
        : [],
    );
  });
}

function exportedReturnTypeFindings(file: SourceFile): Finding[] {
  return walkAst(file).flatMap((node) => {
    if (!ts.isFunctionDeclaration(node) || !isExportedNonComponentFunction(file, node)) return [];
    if (node.type) return [];

    return [
      finding({
        ruleId: "CS007",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message: "Exported non-component functions should declare an explicit return type.",
      }),
    ];
  });
}

function topLevelFunctionName(node: ts.Statement): string | null {
  if (ts.isFunctionDeclaration(node) && node.name) return node.name.text;
  if (!ts.isVariableStatement(node)) return null;

  const [declaration] = node.declarationList.declarations;
  if (!declaration || !ts.isIdentifier(declaration.name)) return null;
  if (
    !declaration.initializer ||
    (!ts.isArrowFunction(declaration.initializer) &&
      !ts.isFunctionExpression(declaration.initializer))
  ) {
    return null;
  }
  return declaration.name.text;
}

function componentFileOrderFindings(file: SourceFile): Finding[] {
  if (
    !file.path.endsWith(".tsx") ||
    isTestOrStoryFile(file) ||
    isRouteFile(file) ||
    file.path.startsWith("src/components/ui/")
  ) {
    return [];
  }

  const firstExportedComponent = file.ast.statements.find(
    (statement) =>
      ts.isFunctionDeclaration(statement) &&
      statement.name &&
      hasExportModifier(statement) &&
      isComponentName(statement.name.text),
  );
  if (!firstExportedComponent) return [];

  const componentLine = lineForNode(file, firstExportedComponent);

  return file.ast.statements.flatMap((statement) => {
    if (
      statement === firstExportedComponent ||
      ts.isImportDeclaration(statement) ||
      ts.isExpressionStatement(statement)
    ) {
      return [];
    }

    const name = topLevelFunctionName(statement);
    if (
      name &&
      isComponentName(name) &&
      !hasExportModifier(statement) &&
      lineForNode(file, statement) < componentLine
    ) {
      return [
        finding({
          ruleId: "RC008",
          severity: "error" as const,
          path: file.path,
          line: lineForNode(file, statement),
          message: `Local subcomponent \`${name}\` should live after the primary exported component.`,
        }),
      ];
    }

    const declaredName =
      ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement)
        ? statement.name.text
        : null;
    if (declaredName?.endsWith("Props") && lineForNode(file, statement) > componentLine) {
      return [
        finding({
          ruleId: "RC008",
          severity: "error" as const,
          path: file.path,
          line: lineForNode(file, statement),
          message: `Props type \`${declaredName}\` should be declared before the component.`,
        }),
      ];
    }

    return [];
  });
}

/**
 * Vendored primitives and test files are exempt from both size budgets: one is
 * not ours to split, the other is expected to be long.
 */
function isExemptFromSizeBudget(file: SourceFile): boolean {
  return isTestOrStoryFile(file) || file.path.startsWith("src/components/ui/");
}

function fileLineBudgetFindings(file: SourceFile): Finding[] {
  if (isExemptFromSizeBudget(file)) return [];
  if (file.lines.length <= FILE_LINE_BUDGET) return [];

  return [
    finding({
      ruleId: "CS011",
      severity: "error" as const,
      path: file.path,
      message: `File has ${file.lines.length} lines; split it before it exceeds the ${FILE_LINE_BUDGET}-line budget.`,
      context: { lines: file.lines.length, budget: FILE_LINE_BUDGET },
    }),
  ];
}

/**
 * **`info`, not `error` — decided 2026-08-14, and the only size rule that is.**
 *
 * `code-style.md` already says how to decide where a seam goes: "extract by
 * responsibility, testability, and scanability, not line count alone." A rule
 * that fails the build at 400 lines says the opposite, and when two rules
 * disagree the one with teeth wins — so this number, not the principle, was
 * choosing the seams.
 *
 * It shows in the code. `design/reconcile.ts` says in its own doc that it was
 * split out "when that file reached its size budget", and three helpers came out
 * of `createRealtimeStore` at 443 lines for no reason but arithmetic. Each
 * shave makes the parent harder to name and the next shave likelier, which is
 * the opposite of what a size rule is for.
 *
 * Still reported, because length IS evidence — a 400-line function is usually
 * doing several things, and the list is a good place to start looking. It is
 * just not evidence enough to block a commit on. The file budget stays an error:
 * `02d83ec` already raised it from 500 to 1000 for exactly this reason, and at
 * that ceiling it catches genuine dumping grounds rather than long-but-coherent
 * files.
 */
function functionLineBudgetFindings(file: SourceFile): Finding[] {
  if (isExemptFromSizeBudget(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (!isTopLevelStatement(node)) return [];
    if (!ts.isFunctionDeclaration(node) || !node.name) return [];

    const lineCount = nodeEndLine(file, node) - lineForNode(file, node) + 1;
    if (lineCount <= FUNCTION_LINE_BUDGET) return [];

    return [
      finding({
        ruleId: "CS012",
        severity: "info" as const,
        path: file.path,
        line: lineForNode(file, node),
        message: `Function \`${node.name.text}\` has ${lineCount} lines — worth a look for a seam, if one is there on its merits.`,
        context: { functionName: node.name.text, lines: lineCount, budget: FUNCTION_LINE_BUDGET },
      }),
    ];
  });
}

/**
 * Four arguments of one type is where the names stop reaching the call site.
 *
 * A threshold rather than a derivation, and set from a measurement rather than
 * from taste. Across 941 functions in this repo: at three, the rule flags
 * `clamp(value, min, max)`, `lerp(from, to, t)` and thirteen `edge(id, from,
 * to)` test helpers, where the order IS the convention — 55 hits, most of them
 * correct code. At four it flags nine, of which eight are functions nobody can
 * call from memory. The ninth is `maxOfN(p50, p99, q, n)`, whose notation its
 * own module doc defines and which is a genuine hazard anyway: transposing `q`
 * and `n` compiles.
 */
const TRANSPOSABLE_PARAMETER_BUDGET = 3;

/**
 * The primitive a parameter reduces to, or nothing.
 *
 * `number | undefined` counts as a number: an optional does not stop a caller
 * transposing it with the required number beside it, which is the whole
 * hazard. A union of two real types does not reduce, and is not counted —
 * nothing else in the signature can be swapped with it silently.
 */
function transposablePrimitive(node: ts.TypeNode | undefined): string | undefined {
  if (!node) return undefined;

  if (ts.isUnionTypeNode(node)) {
    const stated = node.types.filter(
      (arm) => arm.kind !== ts.SyntaxKind.UndefinedKeyword && arm.getText() !== "null",
    );
    const [only] = stated;
    return stated.length === 1 ? transposablePrimitive(only) : undefined;
  }

  switch (node.kind) {
    case ts.SyntaxKind.NumberKeyword:
      return "number";
    case ts.SyntaxKind.StringKeyword:
      return "string";
    case ts.SyntaxKind.BooleanKeyword:
      return "boolean";
    default:
      return undefined;
  }
}

/**
 * A transposition the compiler cannot object to.
 *
 * Written against the thing rather than a proxy for it, which is what decides
 * every part of the predicate. It counts parameters SHARING ONE TYPE, not
 * primitives: a `string` beside a `number` cannot be swapped silently, so
 * `edgeContribution(edge, requestClassId, rate, component, resolved, isWrite)` —
 * two strings and a number — is a long list rather than an ambiguous one, and
 * the compiler is doing its job. It counts them anywhere in the list rather
 * than adjacent, because a caller writes the whole list at once and nothing
 * about a parameter in the middle protects the two either side of it. And it
 * has no arity clause, because at four-of-a-type the arity is already at least
 * four; adding one would be a second number to defend for no coverage.
 *
 * Length alone was the shape rejected first: it flags `renderEdges`, whose
 * eleven parameters are eleven distinct object types, so every transposition
 * is a type error already. So was the call-site reading — three adjacent bare
 * literals — which finds 322 sites in this repo and is almost entirely
 * `cn(…)`, `join(…)` and `resolve(…)`, where positional strings are the point.
 *
 * The fix is an object for the interchangeable half, not for everything: the
 * subject a function is ABOUT stays positional, so a function keeps reading
 * like its siblings.
 */
function positionalParameterFindings(file: SourceFile): Finding[] {
  return walkAst(file).flatMap((node) => {
    if (
      !ts.isFunctionDeclaration(node) &&
      !ts.isArrowFunction(node) &&
      !ts.isFunctionExpression(node) &&
      !ts.isMethodDeclaration(node)
    ) {
      return [];
    }

    const perType = new Map<string, string[]>();
    node.parameters.forEach((parameter) => {
      const primitive = transposablePrimitive(parameter.type);
      if (primitive === undefined) return;
      perType.set(primitive, [...(perType.get(primitive) ?? []), parameter.name.getText()]);
    });

    const worst = [...perType].reduce<[string, string[]] | undefined>(
      (widest, entry) => (widest && widest[1].length >= entry[1].length ? widest : entry),
      undefined,
    );
    if (!worst || worst[1].length <= TRANSPOSABLE_PARAMETER_BUDGET) return [];

    const [primitive, names] = worst;
    const name = declaredFunctionName(node) ?? "This function";

    return [
      finding({
        ruleId: "CS015",
        severity: "error" as const,
        path: file.path,
        line: lineForNode(file, node),
        message: `\`${name}\` takes ${names.length} \`${primitive}\` parameters — ${names.join(", ")} — so a caller can transpose two and still compile. Take them as one object.`,
        context: { functionName: name, primitive, transposable: names },
      }),
    ];
  });
}

/** Whatever the function is called, however it was declared. */
function declaredFunctionName(node: ts.Node): string | undefined {
  if (ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node)) return node.name?.text;
  if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) return node.name.text;
  if (
    ts.isArrowFunction(node) &&
    ts.isVariableDeclaration(node.parent) &&
    ts.isIdentifier(node.parent.name)
  ) {
    return node.parent.name.text;
  }
  return undefined;
}

function hookTupleReturnFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (!ts.isFunctionDeclaration(node) || !node.name || !/^use[A-Z]/.test(node.name.text)) {
      return [];
    }

    return walkAst(file, node).flatMap((child) => {
      if (!ts.isReturnStatement(child) || !child.expression) return [];
      const expression = ts.isAsExpression(child.expression)
        ? child.expression.expression
        : child.expression;
      if (!ts.isArrayLiteralExpression(expression)) return [];

      return [
        finding({
          ruleId: "ST004",
          severity: "error" as const,
          path: file.path,
          line: lineForNode(file, child),
          message: `Hook \`${node.name?.text}\` should return a named object instead of a tuple.`,
        }),
      ];
    });
  });
}

function todoCommentFindings(file: SourceFile): Finding[] {
  return file.lines.flatMap((line, index) => {
    if (!/\b(?:TODO|FIXME)\b/i.test(line)) return [];
    if (/\b(?:TODO|FIXME)\([^)]+\):\s+\S+/.test(line) || /https?:\/\/|#[0-9]+/.test(line)) {
      return [];
    }

    return [
      finding({
        ruleId: "CS008",
        severity: "error",
        path: file.path,
        line: index + 1,
        message: "TODO/FIXME comments need an owner/context, e.g. `TODO(scope): reason`.",
      }),
    ];
  });
}

function magicLiteralFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      ["setTimeout", "setInterval"].includes(node.expression.text)
    ) {
      const delay = node.arguments[1];
      // `setTimeout(fn, 0)` is not a duration — it is "after the current task",
      // an idiom with no magic number in it. Naming it `DELAY_MS = 0` would be
      // strictly worse, which is the tell that the rule was testing "is a
      // numeric literal" when it meant "is an unexplained duration".
      if (delay && ts.isNumericLiteral(delay) && delay.text !== "0") {
        return [
          finding({
            ruleId: "CS009",
            severity: "error" as const,
            path: file.path,
            line: lineForNode(file, delay),
            message: "Timer durations should be named constants.",
          }),
        ];
      }
    }

    if (!ts.isBinaryExpression(node) || !ts.isNumericLiteral(node.right)) return [];
    const leftName = expressionName(node.left);
    const comparesRoundCount = /(?:roundCount|sessionRounds|totalRounds)$/.test(leftName);
    const comparesThreshold =
      node.operatorToken.kind === ts.SyntaxKind.GreaterThanToken ||
      node.operatorToken.kind === ts.SyntaxKind.GreaterThanEqualsToken ||
      node.operatorToken.kind === ts.SyntaxKind.LessThanToken ||
      node.operatorToken.kind === ts.SyntaxKind.LessThanEqualsToken;
    if (!comparesRoundCount || !comparesThreshold || Number(node.right.text) === 0) return [];

    return [
      finding({
        ruleId: "CS009",
        severity: "error" as const,
        path: file.path,
        line: lineForNode(file, node.right),
        message: "Round/session thresholds should be named constants.",
      }),
    ];
  });
}

function branchExtensibilityFindings(file: SourceFile): Finding[] {
  if (!file.path.startsWith("src/components/modules/") && !file.path.startsWith("src/store/")) {
    return [];
  }

  return walkAst(file).flatMap((node) => {
    if (
      ts.isSwitchStatement(node) &&
      /(module|mode|challenge_type)/.test(expressionName(node.expression))
    ) {
      return [
        finding({
          ruleId: "CS010",
          severity: "error" as const,
          path: file.path,
          line: lineForNode(file, node),
          message:
            "Prefer a typed registry/map over switch dispatch for extensible module, mode, or challenge behavior.",
        }),
      ];
    }

    return [];
  });
}

/**
 * `code-style.md`: "Avoid adding new `ok` / `error` variants."
 *
 * The thing being forbidden is a competing result *shape*, not a helper name.
 * The original rule flagged `export function ok` outright, which fires on a
 * constructor that returns the canonical `{ success, data }` — a false positive
 * that can only be silenced by renaming a correct function.
 *
 * So the name is now evidence rather than a verdict. A file that already speaks
 * the canonical shape is using the right convention with a shorter name for it;
 * a file that does not is introducing the variant the document rules out.
 *
 * `ok: true` in an object literal stays an unconditional error, because that is
 * the competing shape itself rather than a hint of it.
 */
function resultShapeFindings(file: SourceFile): Finding[] {
  const message =
    "Fallible helpers should return `{ success: true, data }` or `{ success: false, error }`, where `error` is an `AppError`.";

  const declaresCanonicalShape = /\bsuccess\s*:\s*(?:true|false)\b/.test(file.content);

  const variantFindings = lineFindings(
    file,
    "CS004",
    "error",
    (line) => /\bok\s*:\s*(?:true|false)\b/.test(line),
    message,
  );

  if (declaresCanonicalShape) return variantFindings;

  return [
    ...variantFindings,
    ...lineFindings(
      file,
      "CS004",
      "error",
      (line) => /\bexport\s+function\s+(?:ok|err)\b/.test(line),
      `${message} An \`ok\`/\`err\` constructor is fine over that shape, but this file never mentions it.`,
    ),
  ];
}

/** A screen, which is where a raw message would be read by a person. */
const SCREEN_FOLDER = /^src\/(?:app|components)\//;

const RAW_ERROR_TEXT =
  /\b(?:cause|caught|err|error|exception|reason|thrown)\.message\b|(?<!new Error\()\bString\((?:cause|caught|err|error|exception|reason|thrown)\)/;

/**
 * `code-style.md`: "Use Inline Feedback For Contextual Failures".
 *
 * The words of a library say nothing that a person can act on, and they can hold an address or a
 * credential. `readCaughtError` cleans them and gives the reason and the step.
 */
function rawErrorTextFindings(file: SourceFile): Finding[] {
  if (!SCREEN_FOLDER.test(file.path)) return [];
  return lineFindings(
    file,
    "CS022",
    "error",
    (line) => RAW_ERROR_TEXT.test(line),
    "A screen does not show the message of a thrown error. Use `readCaughtError`, and `FailureMessage` or `showFailure` (ADR-056).",
  );
}

/**
 * `code-style.md`: "Do not write comments that restate the next line of code."
 *
 * The original rule matched a word list — a comment starting `Load`, `Validate`,
 * `Find` and so on. That is a proxy for narration, and it flags the opposite
 * case too: "Load-bearing: the registry is validated at build time, so this
 * second parse exists only to keep the generated module untrusted input" is
 * precisely the comment the rule wants to keep, and it starts with "Load".
 *
 * Restatement is checkable directly. A narration comment is short and its words
 * reappear in the line beneath it — `// Load the registry` over
 * `buildComponentRegistry()`. A comment that explains *why* says something the
 * code does not, so it shares almost nothing with it.
 */
const NARRATION_STOP_WORDS = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "to",
  "for",
  "of",
  "in",
  "on",
  "at",
  "is",
  "it",
  "this",
  "that",
  "from",
  "with",
  "into",
]);

const significantWords = (text: string): string[] =>
  text
    // Split camelCase and PascalCase first, or `loadRegistry` is one opaque
    // token and never matches the `// Load the registry` above it — which is
    // the exact case this rule exists for.
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length > 2 && !NARRATION_STOP_WORDS.has(word));

/** Longest comment we will call narration. Anything longer is explaining. */
const NARRATION_WORD_BUDGET = 6;

function narrationCommentFindings(file: SourceFile): Finding[] {
  return file.lines.flatMap((line, index) => {
    const comment = /^\s*\/\/\s*(.+?)\s*$/.exec(line)?.[1];
    if (comment === undefined) return [];

    // A section BANNER is structural, not explanatory, so "it restates the line
    // below" is not a claim about it — `// ── SARIF ──` above `SARIF_LEVEL`
    // labels a region of the file and would collide with whatever declaration
    // happens to sit first in it.
    if (/^[─=—-]{2,}/.test(comment) || /[─=—-]{2,}\s*$/.test(comment)) return [];

    const commentWords = significantWords(comment);
    if (commentWords.length === 0 || commentWords.length > NARRATION_WORD_BUDGET) return [];

    // The next line that is actually code — a narration comment sits directly
    // above what it narrates, but a blank line between is still the same thing.
    const nextCode = file.lines
      .slice(index + 1, index + 3)
      .find((candidate) => candidate.trim().length > 0 && !isCommentLine(candidate));
    if (nextCode === undefined) return [];

    const codeWords = new Set(significantWords(nextCode));
    const restated = commentWords.filter((word) => codeWords.has(word));

    // Every significant word already appears in the code below it.
    if (restated.length < commentWords.length) return [];

    return [
      finding({
        ruleId: "CS005",
        severity: "error",
        path: file.path,
        line: index + 1,
        message:
          "This comment restates the line below it. Keep comments for counterintuitive behavior, bugs, or constraints.",
      }),
    ];
  });
}

function formConventionFindings(file: SourceFile): Finding[] {
  if (!file.path.endsWith(".tsx") || isTestOrStoryFile(file)) return [];

  /**
   * "Real" is doing the work in the rule name, and the original check ignored
   * it — any `<form` at all counted.
   *
   * `code-style.md` defines the threshold and this now matches it: "Use React
   * Hook Form for real forms: **multi-field input**, validation, submission,
   * server errors, and async actions", against "simple local controls can stay
   * as local state".
   *
   * So two fields, not one. A `<form action={serverAction}>` around a single
   * input — rename, search, one-line capture — is the local control the document
   * exempts, and it works with JavaScript disabled. Demanding React Hook Form
   * there adds a client bundle and a hydration dependency to something that
   * needs neither.
   *
   * A single field with genuine validation is a judgment call, and stays one:
   * this rule is deliberately quiet about it rather than guessing.
   */
  const hasFormElement = /<form\b/.test(file.content);
  const fieldCount = (
    file.content.match(/<(?:input|textarea|select|Input|Textarea|Select|Field)\b/g) ?? []
  ).length;
  const usesReactHookForm = /\buseForm(?:\s*<[^)]*>)?\s*\(/.test(file.content);
  const usesZodResolver = /\bzodResolver\s*\(/.test(file.content);

  return [
    ...(hasFormElement && fieldCount >= 2 && !usesReactHookForm
      ? [
          finding({
            ruleId: "RC004",
            severity: "error" as const,
            path: file.path,
            message: "Real forms should use React Hook Form instead of hand-rolled form state.",
          }),
        ]
      : []),
    ...(usesReactHookForm && !usesZodResolver
      ? [
          finding({
            ruleId: "RC005",
            severity: "error" as const,
            path: file.path,
            message: "React Hook Form forms should use a Zod resolver.",
          }),
        ]
      : []),
  ];
}

function isInteractiveNativeTag(tagName: string): boolean {
  return ["a", "button", "input", "select", "summary", "textarea"].includes(tagName);
}

function accessibilityFindings(file: SourceFile): Finding[] {
  if (!file.path.endsWith(".tsx") || isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (!isJsxOpeningLikeElement(node)) return [];

    const tagName = jsxTagNameText(node.tagName);
    const hasOnClick = hasJsxAttribute(node, "onClick");

    const clickFinding =
      hasOnClick &&
      /^[a-z]+$/.test(tagName) &&
      !isInteractiveNativeTag(tagName) &&
      (!hasJsxAttribute(node, "role") ||
        !hasJsxAttribute(node, "tabIndex") ||
        (!hasJsxAttribute(node, "onKeyDown") && !hasJsxAttribute(node, "onKeyUp")))
        ? [
            finding({
              ruleId: "AX001",
              severity: "error" as const,
              path: file.path,
              line: lineForNode(file, node),
              message:
                "Clickable non-interactive elements need role, tabIndex, and keyboard handling.",
            }),
          ]
        : [];

    const imageFinding =
      (tagName === "img" || tagName === "Image") && !hasJsxAttribute(node, "alt")
        ? [
            finding({
              ruleId: "AX002",
              severity: "error" as const,
              path: file.path,
              line: lineForNode(file, node),
              message: "Images need explicit alt text, even when decorative.",
            }),
          ]
        : [];

    const iconButtonSize = jsxStringAttributeValue(node, "size");
    const isIconButton =
      (tagName === "button" || tagName === "Button") &&
      hasOnClick &&
      (iconButtonSize === "icon" || iconButtonSize === "icon-sm");
    const iconButtonFinding =
      isIconButton && !hasJsxAttribute(node, "aria-label") && !hasJsxAttribute(node, "title")
        ? [
            finding({
              ruleId: "AX003",
              severity: "error" as const,
              path: file.path,
              line: lineForNode(file, node),
              message: "Icon-only buttons need an accessible name.",
            }),
          ]
        : [];

    return [...clickFinding, ...imageFinding, ...iconButtonFinding];
  });
}

/**
 * The earlier project pinned this to two known files. Generalised here: any module that
 * imports a `.json` file has taken in data the type system will happily lie
 * about — `resolveJsonModule` infers a structure from today's file contents and
 * asserts it as truth. Zod at that boundary is the only thing that makes the
 * inferred type honest.
 */
function staticJsonBoundaryFindings(file: SourceFile): Finding[] {
  const bindings = Array.from(
    file.content.matchAll(/import\s+([A-Za-z0-9_]+)\s+from\s+["'][^"']+\.json["']/g),
    (match) => match[1],
  ).filter((binding): binding is string => Boolean(binding));

  return bindings.flatMap((binding) =>
    new RegExp(`(?:parse|safeParse)\\s*\\(\\s*${binding}\\s*\\)`).test(file.content)
      ? []
      : [
          finding({
            ruleId: "ZD002",
            severity: "error" as const,
            path: file.path,
            ...lineNumber(lineForText(file, binding)),
            message: `Static JSON import \`${binding}\` must be parsed with a Zod schema.`,
          }),
        ],
  );
}

/**
 * `exactOptionalPropertyTypes` distinguishes "absent" from "present and
 * undefined", so an optional field cannot be assigned `undefined` directly.
 */
function lineNumber(line: number | undefined): { line?: number } {
  return line === undefined ? {} : { line };
}

function serverActionConventionFindings(file: SourceFile): Finding[] {
  if (!/\/actions\.[tj]sx?$/.test(file.path)) return [];
  if (/["']use server["']/.test(file.content)) return [];

  return [
    finding({
      ruleId: "NX003",
      severity: "error",
      path: file.path,
      message:
        "Files named `actions` are reserved for Server Actions and must start with `use server`.",
    }),
  ];
}

function propertyAssignmentValue(
  objectLiteral: ts.ObjectLiteralExpression,
  propertyName: string,
): ts.Expression | null {
  const property = objectLiteral.properties.find((item) => {
    if (!ts.isPropertyAssignment(item)) return false;
    const name = item.name;
    return (
      (ts.isIdentifier(name) || ts.isStringLiteral(name)) &&
      name.text.toLowerCase() === propertyName.toLowerCase()
    );
  });

  return property && ts.isPropertyAssignment(property) ? property.initializer : null;
}

function clientMutationFetchFindings(file: SourceFile): Finding[] {
  if (!isUseClientFile(file) || isTestOrStoryFile(file)) {
    return [];
  }

  return walkAst(file).flatMap((node) => {
    if (!ts.isCallExpression(node) || expressionName(node.expression) !== "fetch") return [];
    const [, init] = node.arguments;
    if (!init || !ts.isObjectLiteralExpression(init)) return [];

    const method = propertyAssignmentValue(init, "method");
    if (!method || !ts.isStringLiteral(method) || !MUTATION_METHODS.has(method.text)) return [];

    return [
      finding({
        ruleId: "NX004",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message:
          "Client UI mutations should use Server Actions unless the route is an explicit API surface.",
      }),
    ];
  });
}

function derivedStateEffectFindings(file: SourceFile): Finding[] {
  if (!file.path.endsWith(".tsx") || isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (!ts.isCallExpression(node) || expressionName(node.expression) !== "useEffect") return [];
    const callback = node.arguments[0];
    if (!callback || (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)))
      return [];
    if (!ts.isBlock(callback.body)) return [];
    const statements = callback.body.statements;
    if (statements.length !== 1) return [];
    const [statement] = statements;
    if (!statement || !ts.isExpressionStatement(statement) || !isSetterCall(statement.expression))
      return [];

    return [
      finding({
        ruleId: "ST002",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message:
          "Do not mirror derived state in `useEffect`; compute it during render or with `useMemo`.",
      }),
    ];
  });
}

const isFunctionNode = (node: ts.Node): boolean =>
  ts.isFunctionDeclaration(node) ||
  ts.isFunctionExpression(node) ||
  ts.isArrowFunction(node) ||
  ts.isMethodDeclaration(node);

/** Every function enclosing `node`, outermost first. */
function enclosingFunctions(node: ts.Node): ts.Node[] {
  if (!node.parent) return [];
  const above = enclosingFunctions(node.parent);
  return isFunctionNode(node.parent) ? [...above, node.parent] : above;
}

const callsUseTransition = (scope: ts.Node): boolean =>
  hasNodeMatching(
    scope,
    (child) =>
      ts.isCallExpression(child) &&
      ts.isIdentifier(child.expression) &&
      child.expression.text === "useTransition",
  );

function manualPendingStateFindings(file: SourceFile): Finding[] {
  if (!file.path.endsWith(".tsx") || isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    if (
      (!ts.isFunctionDeclaration(node) &&
        !ts.isFunctionExpression(node) &&
        !ts.isArrowFunction(node)) ||
      !node.body
    ) {
      return [];
    }
    if (!(
      ts.canHaveModifiers(node) &&
      ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.AsyncKeyword)
    )) {
      return [];
    }
    if (!ts.isBlock(node.body)) return [];

    const setterCalls = walkAst(file, node.body).filter((child) => isSetterCall(child));
    const pendingSetters = setterCalls.flatMap((child) => {
      if (!ts.isCallExpression(child) || !ts.isIdentifier(child.expression)) return [];
      const [value] = child.arguments;
      if (!value || value.kind !== ts.SyntaxKind.TrueKeyword) return [];
      if (
        !/^(setActing|setIsLoading|setLoading|setPending|setSubmitting)$/.test(
          child.expression.text,
        )
      ) {
        return [];
      }
      return [child.expression.text];
    });

    const hasAwait = hasNodeMatching(node.body, ts.isAwaitExpression);
    const resetsPending = pendingSetters.some((setterName) =>
      setterCalls.some((child) => {
        if (!ts.isCallExpression(child) || !ts.isIdentifier(child.expression)) return false;
        const [value] = child.arguments;
        return child.expression.text === setterName && value?.kind === ts.SyntaxKind.FalseKeyword;
      }),
    );

    if (!hasAwait || !resetsPending || pendingSetters.length === 0) return [];

    /**
     * Scoped to the enclosing component, not the file.
     *
     * The bail-out used to be `useTransition` appearing anywhere in the file,
     * which is the same proxy shape as the rest: it asked "does this file
     * mention the right API" when it meant "does this component use it". One
     * component adopting a transition silently excused every sibling in the
     * file from the rule — and a file with two components is the normal case.
     *
     * The outermost enclosing function is the component in practice. Staying at
     * that granularity rather than the offending function keeps a component
     * that genuinely drives its pending state through a transition from being
     * flagged for a nested helper, which is the miss-over-false-positive
     * direction this checker prefers.
     */
    const [component] = enclosingFunctions(node);
    if (callsUseTransition(component ?? node)) return [];

    return [
      finding({
        ruleId: "ST003",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message:
          "Async pending UI should use `useTransition` instead of manually toggling loading state.",
      }),
    ];
  });
}

/**
 * Every path in the repo, once.
 *
 * CS013 asks about each backticked token it judges, and a rule that walked the
 * tree per token would be the slowest thing in the checker. Cached on
 * `repoRoot`, which does not change within a run.
 */
const repoInventoryCache = new Map<string, { paths: Set<string>; basenames: Set<string> }>();

function repoInventory(repoRoot: string): { paths: Set<string>; basenames: Set<string> } {
  const cached = repoInventoryCache.get(repoRoot);
  if (cached) return cached;

  const paths = new Set<string>();
  const basenames = new Set<string>();

  const walk = (absolutePath: string): void => {
    const name = path.basename(absolutePath);
    if (EXCLUDED_DIRECTORIES.has(name) || name === ".git") return;

    const relative = relativePath(repoRoot, absolutePath);
    if (relative !== "") {
      paths.add(relative);
      basenames.add(name);
    }

    if (!statSync(absolutePath).isDirectory()) return;
    for (const entry of readdirSync(absolutePath)) walk(path.join(absolutePath, entry));
  };

  walk(repoRoot);
  const inventory = { paths, basenames };
  repoInventoryCache.set(repoRoot, inventory);
  return inventory;
}

/**
 * Repo paths a comment can be held to.
 *
 * Only a first segment this repo owns is resolved. `zustand/vanilla`,
 * `next/server` and `bases/base/ui/progress.tsx` are somebody else's tree, and
 * guessing at them is how this rule would earn a reputation for crying wolf.
 */
const COMMENT_PATH_ROOTS = new Set(["src", "docs", "tests", "registry", "scripts", "prisma"]);
const COMMENT_PATH_CONTEXTS = new Set([
  "app",
  "board",
  "components",
  "design",
  "registry",
  "render",
  "scenario",
  "shared",
  "simulation",
]);

/** Path characters only. Anything else is prose, maths, CSS or JSX. */
const PATH_SHAPED = /^[\w.\-[\]]+(?:\/[\w.\-[\]]+)*\/?$/;
const REPO_FILE_EXTENSION = /\.(?:ts|tsx|md|ya?ml|json|prisma)$/;
const BACKTICKED = /`([^`\n]{2,80})`/g;

/**
 * Whether a backticked token in a comment names something that is still there,
 * or `undefined` when it is not this rule's business.
 *
 * `undefined` covers most of what comments backtick — identifiers, enum values,
 * routes, package specifiers, arithmetic. The rule only judges what is
 * unambiguously a path into this repo.
 */
function commentPathResolves(
  token: string,
  repoPaths: ReadonlySet<string>,
  repoBasenames: ReadonlySet<string>,
): boolean | undefined {
  // `@/x` is this repo's own alias for `src/x` (tsconfig `paths`), so it is
  // checkable — unlike `@vercel/functions`, which is somebody's package. The
  // slash right after the `@` is what tells them apart.
  const aliased = token.startsWith("@/") ? `src/${token.slice(2)}` : token;

  // Routes (`/designs`) and scoped packages carry characters this does not
  // admit, so they never reach the resolution below.
  if (!PATH_SHAPED.test(aliased)) return undefined;

  // An EXTENSION is not a path. `.design.yaml` names the format's own suffix
  // (FORMAT §2) and `.yaml` names what editors key off — neither is a
  // file anyone could grep for, and the rule's whole premise is that a reader
  // greps what it points at. A leading dot with no slash is the shape: a real
  // dotfile reference in this repo is written with its directory
  // (`.github/workflows/design.yml`).
  if (aliased.startsWith(".") && !aliased.includes("/")) return undefined;

  const path = aliased.replace(/\/$/, "");
  const head = path.split("/")[0] ?? "";

  if (path.includes("/")) {
    // `registry` is both a repo root and a context, so try every root a known
    // first segment could mean rather than stopping at the first. Since Phase 22
    // four of the contexts live in the engine package, and a comment naming
    // `design/store.ts` means the same file it always did.
    const roots = [
      ...(COMMENT_PATH_ROOTS.has(head) ? ["", "packages/kzkt/"] : []),
      ...(COMMENT_PATH_CONTEXTS.has(head) ? ["src/", "packages/kzkt/src/"] : []),
    ];
    if (roots.length > 0) {
      // A module reference may omit the extension the file carries.
      return roots.some((root) =>
        ["", ".ts", ".tsx"].some((extension) => repoPaths.has(`${root}${path}${extension}`)),
      );
    }
  }

  if (!REPO_FILE_EXTENSION.test(path)) return undefined;
  return repoBasenames.has(path.split("/").at(-1) ?? path);
}

function commentPathFindings(
  file: SourceFile,
  repoPaths: ReadonlySet<string>,
  repoBasenames: ReadonlySet<string>,
): Finding[] {
  return file.lines.flatMap((line, index) => {
    if (!isCommentLine(line)) return [];
    return [...line.matchAll(BACKTICKED)].flatMap((match) => {
      const token = match[1] ?? "";
      if (commentPathResolves(token, repoPaths, repoBasenames) !== false) return [];
      return [
        finding({
          ruleId: "CS013",
          severity: "error",
          path: file.path,
          line: index + 1,
          message: `This comment points at \`${token}\`, which is not in the repo. A reader who greps it finds nothing — rename the reference or drop it.`,
        }),
      ];
    });
  });
}

/**
 * A preposition standing alone, with no head noun at all.
 *
 * Only these two. `from`/`to` name an edge's endpoints, an email's recipient and
 * a gradient's stops; `at` names a point. All are correct English and none is a
 * dangling phrase, which one run of the broader list demonstrated at length.
 */
const BARE_PREPOSITIONS = new Set(["of", "for"]);

/**
 * Abbreviations this codebase does not use, and a regression guard rather than a
 * backlog: every one is at zero occurrences today. `Props`, `Ref`, `Config` and
 * `Pct` are deliberately absent — settled as blessed, being either React's own
 * vocabulary or near-universal, and `Pct` for a percent on 2026-12-10.
 */
const BANNED_ABBREVIATIONS = [
  "Repo",
  "Cfg",
  "Impl",
  "Idx",
  "Msg",
  "Val",
  "Elem",
  "Mgr",
  "Btn",
  "Ctx",
  "Tmp",
];

/** Mechanism words where a domain word exists. Also all at zero. */
const MECHANISM_WORDS = ["materialise", "materialize", "sink", "hydrate", "dehydrate", "marshal"];

interface DeclaredName {
  name: string;
  line: number;
}

/**
 * Every name this file DECLARES.
 *
 * Declarations only, never string literals or imported symbols — which is what
 * keeps the rule off `mode: "sync"` (schema vocabulary), off `NextAuthConfig`
 * (third-party and unrenameable), and off `adapter.ts` (a filename at a real
 * ports-and-adapters boundary). Scoping to declarations is the defence; an
 * allowlist would be the thing that rots into an inventory nobody trusts.
 */
function declaredNames(file: SourceFile): DeclaredName[] {
  return walkAst(file).flatMap((node) => {
    const isNamed =
      ts.isFunctionDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isVariableDeclaration(node) ||
      ts.isMethodSignature(node) ||
      ts.isPropertySignature(node);

    if (!isNamed || !node.name || !ts.isIdentifier(node.name)) return [];

    /*
     * A DATA field is exempt; a field holding a FUNCTION is not.
     *
     * The rule's premise is that a reader meets a name with no signature in
     * front of them. A data field has no signature to open — `migratedFrom:
     * number` shows its type where it is declared, and "migrated from version
     * one" is a provenance phrase rather than a dangling query. A field whose
     * type is a function is a call in a field's clothing, which is exactly
     * `Figure.of` — the worst name this rule found.
     *
     * Keyed on the TYPE rather than on grammar. An earlier version exempted
     * anything ending `-ed`, which let `servedRates` through: a real function
     * whose head happens to be a participle.
     */
    const isDataField =
      ts.isPropertySignature(node) && node.type !== undefined && !ts.isFunctionTypeNode(node.type);
    if (isDataField) return [];

    return [{ name: node.name.text, line: lineForNode(file, node) }];
  });
}

function namingFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file)) return [];

  return declaredNames(file).flatMap(({ name, line }) => {
    const at = { path: file.path, line };

    const abbreviation = BANNED_ABBREVIATIONS.find((each) =>
      new RegExp(`(^|[a-z0-9])${each}([A-Z]|s?$)`).test(name),
    );
    if (abbreviation !== undefined) {
      return [
        finding({
          ruleId: "CS014",
          severity: "error" as const,
          ...at,
          message: `\`${name}\` abbreviates \`${abbreviation}\`. This codebase spells words out — only HTTP, API, URL, id, Props, Ref, Config and Pct are taken as universal.`,
          context: { name, abbreviation },
        }),
      ];
    }

    const mechanism = MECHANISM_WORDS.find((each) => name.toLowerCase().includes(each));
    if (mechanism !== undefined) {
      return [
        finding({
          ruleId: "CS014",
          severity: "error" as const,
          ...at,
          message: `\`${name}\` names a mechanism (\`${mechanism}\`) where the domain has a word. Say what it does in the language of the thing rather than the plumbing.`,
          context: { name, mechanism },
        }),
      ];
    }

    if (BARE_PREPOSITIONS.has(name)) {
      return [
        finding({
          ruleId: "CS014",
          severity: "warn" as const,
          ...at,
          message: `\`${name}\` is a preposition with no head noun at all. Nothing can complete it.`,
          context: { name },
        }),
      ];
    }

    return [];
  });
}

/*
 * CS016 reads `docs/reference/GLOSSARY.md` when it runs. A glossary section
 * whose heading names a context in the table of `docs/reference/strategic-ddd.md`
 * covers that context's home, so a new section adds its words with no change
 * here, and a word stays right in a context whose section does not retire it.
 */
const GLOSSARY_PATH = "docs/reference/GLOSSARY.md";
const CONTEXT_MAP_PATH = "docs/reference/strategic-ddd.md";
const IDENTIFIER_SHAPE = /^[A-Za-z_$][\w$]*$/;

interface MarkdownTableRow {
  header: string[];
  cells: string[];
}

function splitTableCells(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

interface MarkdownTable {
  header: string[];
  rows: MarkdownTableRow[];
}

function markdownTables(markdown: string): MarkdownTable[] {
  const lines = markdown.split(/\r?\n/);
  const isTableLine = (line: string): boolean => line.trimStart().startsWith("|");

  return lines.flatMap((line, index) => {
    const cells = splitTableCells(line);
    const isDelimiterRow = isTableLine(line) && cells.every((cell) => /^:?-+:?$/.test(cell));
    if (!isDelimiterRow || index === 0) return [];

    const header = splitTableCells(lines[index - 1] ?? "");
    const bodyEnd = lines.findIndex((candidate, at) => at > index && !isTableLine(candidate));
    const body = lines.slice(index + 1, bodyEnd === -1 ? undefined : bodyEnd);
    return [{ header, rows: body.map((row) => ({ header, cells: splitTableCells(row) })) }];
  });
}

/** Backticked names that could be identifiers. A quoted value, `"converged"`, gives `settled`. */
function backtickedIdentifiers(text: string): string[] {
  return Array.from(text.matchAll(/`([^`\n]+)`/g), (match) =>
    (match[1] ?? "").replace(/^"(.*)"$/, "$1"),
  ).filter((token) => IDENTIFIER_SHAPE.test(token));
}

/** `latencyP99Ms` gives latency, p, 99, ms. `MAX_ITERATIONS` gives max, iterations. */
function identifierWords(name: string): string[] {
  return (name.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/g) ?? []).map((word) => word.toLowerCase());
}

function containsWordRun(words: string[], run: string[]): boolean {
  if (run.length === 0) return false;
  return words.some((_, start) => run.every((word, offset) => words[start + offset] === word));
}

interface ContextHome {
  name: string;
  /** Each folder that a backticked path of the `Home` cell names. */
  homes: string[];
}

interface RetiredName {
  name: string;
  words: string[];
  /**
   * True when a replacement keeps the retired words, as `utilisation` becomes
   * `chargedUtilisationRatio`. The glossary retires that name and not the word,
   * so only the whole name matches.
   */
  isWholeNameOnly: boolean;
  replacement: string;
}

interface GlossaryContext {
  name: string;
  homes: string[];
  retiredNames: RetiredName[];
  /** Each name that a table of the section writes in backticks and does not retire. */
  currentNames: Set<string>;
  /**
   * The words that a row named "<something> unit" writes in its `In code` cell,
   * as the Board's "world unit" writes `Width` and `Gap`. A number that ends in
   * one of them states its unit.
   */
  unitWords: Set<string>;
}

interface GlossaryReading {
  contexts: GlossaryContext[];
  /** Each table that the check expects and cannot read. A problem fails the check. */
  problems: Finding[];
}

function glossaryProblem(problemPath: string, message: string): Finding {
  return finding({ ruleId: "CS016", severity: "error", path: problemPath, message });
}

function readContextHomes(repoRoot: string): { homes: ContextHome[]; problems: Finding[] } {
  const absolutePath = path.join(repoRoot, CONTEXT_MAP_PATH);
  if (!existsSync(absolutePath)) {
    return {
      homes: [],
      problems: [
        glossaryProblem(
          CONTEXT_MAP_PATH,
          "The file is missing, so CS016 cannot find the home of a context.",
        ),
      ],
    };
  }

  const rows = markdownTables(readFileSync(absolutePath, "utf-8"))
    .filter(({ header }) => header[0] === "Context" && header[1] === "Home")
    .flatMap((table) => table.rows);
  if (rows.length === 0) {
    return {
      homes: [],
      problems: [
        glossaryProblem(
          CONTEXT_MAP_PATH,
          "No table with the columns `Context` and `Home` has a row, so CS016 cannot find the home of a context.",
        ),
      ],
    };
  }

  const readings = rows.map(({ cells }) => {
    const name = (cells[0] ?? "").replace(/\*/g, "").trim();
    const homes = Array.from((cells[1] ?? "").matchAll(/`([^`]+)`/g), (match) => match[1] ?? "");
    return { name, homes };
  });
  const contextHomes = readings.filter(({ name, homes }) => name && homes.length > 0);
  const problems = readings.flatMap(({ name, homes }) =>
    name && homes.length > 0
      ? []
      : [
          glossaryProblem(
            CONTEXT_MAP_PATH,
            `The row for \`${name || "(no name)"}\` has no context name or no home in backticks.`,
          ),
        ],
  );
  return { homes: contextHomes, problems };
}

function glossarySections(markdown: string): Map<string, string> {
  return new Map(
    markdown
      .split(/^## /m)
      .slice(1)
      .map((part): [string, string] => {
        const headingEnd = part.indexOf("\n");
        return [part.slice(0, headingEnd).trim(), part.slice(headingEnd + 1)];
      }),
  );
}

/** The names that a `Today` cell retires. A name after "in" is where the rename applies. */
function retiredTokensOfCell(cell: string): string[] {
  return Array.from(cell.matchAll(/`([^`\n]+)`/g)).flatMap((match) => {
    const token = (match[1] ?? "").replace(/^"(.*)"$/, "$1");
    const isPlace = /\bin\s+$/.test(cell.slice(0, match.index));
    return IDENTIFIER_SHAPE.test(token) && !isPlace ? [token] : [];
  });
}

const RENAME_CELL_CONNECTIVES = new Set(["a", "and", "as", "the", "key", "field", "term", "types"]);

/**
 * True when a `Today` cell only lists names: "the key `segments`, and `segment`".
 * A quoted word "in prose" is a target for prose, and "the word in other names"
 * asks for the word, so neither is a condition.
 */
function isPlainNameList(cell: string): boolean {
  const prose = cell
    .replace(/`[^`\n]+`/g, " ")
    .replace(/"[^"\n]*"\s+in prose/g, " ")
    .replace(/and the word in other names/g, " ");
  return (prose.match(/[A-Za-z]+/g) ?? []).every((word) =>
    RENAME_CELL_CONNECTIVES.has(word.toLowerCase()),
  );
}

/*
 * A cell that only lists names retires each name as a word, so `segment` also
 * finds `segmentKinds`. A cell with a condition in prose ("in the output")
 * retires only the names that it writes, whole, because the check cannot read
 * the condition. A `Where` column is a condition too. A row whose `Becomes` cell names no code form is skipped,
 * because its name is still to be chosen.
 */
function glossaryContext(
  renameTables: MarkdownTable[],
  allTables: MarkdownTable[],
  { name, homes }: ContextHome,
): GlossaryContext {
  const renameRows = renameTables.flatMap((table) => table.rows);
  /*
   * A swap: `Repository` becomes `LocalRepository`, and `RepositoryOrigin` becomes `Repository`. A
   * name that another row of the section takes is in use again, so it is not retired.
   */
  const retiredTokensOfRow = (row: MarkdownTableRow): string[] =>
    retiredTokensOfCell(row.cells[0] ?? "").filter(
      (token) =>
        !renameRows.some(
          (other) => other !== row && backtickedIdentifiers(other.cells[1] ?? "").includes(token),
        ),
    );
  const retiredTokens = new Set(renameRows.flatMap(retiredTokensOfRow));
  const tableCellText = allTables
    .flatMap((table) => table.rows)
    .flatMap(({ cells }) => cells)
    .join(" ");
  const currentNames = new Set(
    backtickedIdentifiers(tableCellText).filter((token) => !retiredTokens.has(token)),
  );
  const currentNameWords = Array.from(currentNames, identifierWords);

  const retiredNames = renameRows.flatMap((row) => {
    const { header, cells } = row;
    const [todayCell = "", becomesCell = ""] = cells;
    const replacements = backtickedIdentifiers(becomesCell);
    if (replacements.length === 0) return [];

    const isWordList = !header.includes("Where") && isPlainNameList(todayCell);
    return retiredTokensOfRow(row).map((retired) => {
      const words = identifierWords(retired);
      const isKeptByCurrentName = currentNameWords.some((current) =>
        containsWordRun(current, words),
      );
      const isWholeNameOnly = !isWordList || isKeptByCurrentName;
      return { name: retired, words, isWholeNameOnly, replacement: replacements.join(", ") };
    });
  });

  const unitWords = new Set(
    allTables
      .flatMap(({ rows }) => rows)
      .filter(({ cells }) => /^\S+ unit$/.test(cells[0] ?? ""))
      .flatMap(({ header, cells }) => backtickedIdentifiers(cells[header.indexOf("In code")] ?? ""))
      .map((word) => word.toLowerCase()),
  );

  return { name, homes, retiredNames, currentNames, unitWords };
}

/*
 * Each context with a section must have a table whose first two columns are
 * `Today` and `Becomes`, with a row. A renamed column or an emptied table
 * fails, because otherwise the check would pass on nothing.
 */
function readGlossary(repoRoot: string): GlossaryReading {
  const { homes, problems: homeProblems } = readContextHomes(repoRoot);
  const absolutePath = path.join(repoRoot, GLOSSARY_PATH);
  if (!existsSync(absolutePath)) {
    return {
      contexts: [],
      problems: [
        ...homeProblems,
        glossaryProblem(
          GLOSSARY_PATH,
          "The file is missing, so CS016 has no retired word to check.",
        ),
      ],
    };
  }

  const sections = glossarySections(readFileSync(absolutePath, "utf-8"));
  const readings = homes.flatMap((contextHome) => {
    const section = sections.get(contextHome.name);
    if (section === undefined) return [];

    const allTables = markdownTables(section);
    const renameTables = allTables.filter(
      ({ header }) => header[0] === "Today" && header[1] === "Becomes",
    );
    const hasRenameRow = renameTables.some((table) => table.rows.length > 0);
    const problem = hasRenameRow
      ? []
      : [
          glossaryProblem(
            GLOSSARY_PATH,
            `The ${contextHome.name} section has no table with the columns \`Today\` and \`Becomes\` and a row, so CS016 cannot read what it retires.`,
          ),
        ];
    return [{ context: glossaryContext(renameTables, allTables, contextHome), problem }];
  });
  const noSection =
    readings.length === 0 && homes.length > 0
      ? [
          glossaryProblem(
            GLOSSARY_PATH,
            "No section heading names a context of `docs/reference/strategic-ddd.md`, so CS016 has no retired word to check.",
          ),
        ]
      : [];

  return {
    contexts: readings.map(({ context }) => context),
    problems: [...homeProblems, ...noSection, ...readings.flatMap(({ problem }) => problem)],
  };
}

function contextForFile(
  file: SourceFile,
  contexts: GlossaryContext[],
): GlossaryContext | undefined {
  return contexts.find(({ homes }) => homes.some((home) => file.path.startsWith(`${home}/`)));
}

interface NamedDeclaration {
  name: string;
  line: number;
}

/**
 * Each name this file declares, data fields included — unlike `declaredNames`,
 * whose CS014 has a reason to skip them. A destructured binding repeats a name
 * declared elsewhere, so it is not one.
 */
function namedDeclarations(file: SourceFile): NamedDeclaration[] {
  return walkAst(file).flatMap((node) => {
    const isDeclaration =
      ts.isFunctionDeclaration(node) ||
      ts.isVariableDeclaration(node) ||
      ts.isParameter(node) ||
      ts.isPropertySignature(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isMethodSignature(node) ||
      ts.isGetAccessorDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isEnumMember(node);
    if (!isDeclaration || !node.name || !ts.isIdentifier(node.name)) return [];

    return [{ name: node.name.text, line: lineForNode(file, node) }];
  });
}

function retiredWordFindings(file: SourceFile, contexts: GlossaryContext[]): Finding[] {
  const context = contextForFile(file, contexts);
  if (!context || isTestOrStoryFile(file)) return [];

  return namedDeclarations(file).flatMap(({ name, line }) => {
    if (context.currentNames.has(name)) return [];

    const words = identifierWords(name);
    const retired = context.retiredNames.find((candidate) =>
      candidate.isWholeNameOnly ? candidate.name === name : containsWordRun(words, candidate.words),
    );
    if (!retired) return [];

    return [
      finding({
        ruleId: "CS016",
        severity: "error",
        path: file.path,
        line,
        message: `\`${name}\` uses \`${retired.name}\`, which the ${context.name} section of the glossary retires. It becomes ${retired.replacement}.`,
        legacyKey: name,
      }),
    ];
  });
}

const UNIT_OR_KIND_WORDS = new Set([
  "ms",
  "rps",
  "bytes",
  "units",
  "share",
  "ratio",
  "pct",
  "count",
  "index",
  "position",
]);
const ARITHMETIC_OPERATORS = new Set([
  ts.SyntaxKind.AsteriskToken,
  ts.SyntaxKind.SlashToken,
  ts.SyntaxKind.MinusToken,
  ts.SyntaxKind.PercentToken,
  ts.SyntaxKind.AsteriskAsteriskToken,
]);

function isNumberTypeNode(typeNode: ts.TypeNode | undefined): boolean {
  if (!typeNode) return false;
  if (typeNode.kind === ts.SyntaxKind.NumberKeyword) return true;
  if (!ts.isUnionTypeNode(typeNode)) return false;

  const valueTypes = typeNode.types.filter(
    (member) =>
      member.kind !== ts.SyntaxKind.UndefinedKeyword &&
      !(ts.isLiteralTypeNode(member) && member.literal.kind === ts.SyntaxKind.NullKeyword),
  );
  return valueTypes.length === 1 && valueTypes[0]?.kind === ts.SyntaxKind.NumberKeyword;
}

/** A number by its syntax alone: the checker has no type checker. `+` is out, because it joins strings too. */
function isNumericExpression(expression: ts.Expression | undefined): boolean {
  if (!expression) return false;
  if (ts.isParenthesizedExpression(expression)) return isNumericExpression(expression.expression);
  if (ts.isNumericLiteral(expression)) return true;
  if (ts.isPrefixUnaryExpression(expression)) return ts.isNumericLiteral(expression.operand);
  if (ts.isBinaryExpression(expression))
    return ARITHMETIC_OPERATORS.has(expression.operatorToken.kind);
  if (!ts.isCallExpression(expression)) return false;

  const callee = expression.expression;
  return (
    ts.isPropertyAccessExpression(callee) &&
    ts.isIdentifier(callee.expression) &&
    callee.expression.text === "Math"
  );
}

function isExported(node: ts.Node): boolean {
  if (!ts.canHaveModifiers(node)) return false;
  return (ts.getModifiers(node) ?? []).some(
    (modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword,
  );
}

const endsInUnitOrKind = (name: string, unitWords: ReadonlySet<string> = new Set()): boolean => {
  const lastWord = identifierWords(name).at(-1) ?? "";
  return UNIT_OR_KIND_WORDS.has(lastWord) || unitWords.has(lastWord);
};

/**
 * A field whose unit another field of its record names: `value` beside `unit`,
 * `result` beside `equation`, `given` and `used` beside `field`. No one unit
 * ending can be right for them. The product owner chose the exemption on
 * 2026-12-10 over a `Value` kind.
 */
const UNIT_FROM_SIBLING_FIELDS = new Set(["value", "result", "given", "used"]);

/** `EPSILON` is the standard numeric name for a tolerance, as `Number.EPSILON` is. */
const isEpsilonName = (name: string): boolean => name === "EPSILON" || name.endsWith("_EPSILON");

function isExportedNumberConstant(node: ts.Node): node is ts.VariableDeclaration {
  if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name)) return false;
  const statement = node.parent.parent;
  if (!ts.isVariableStatement(statement) || !isExported(statement)) return false;
  return node.type ? isNumberTypeNode(node.type) : isNumericExpression(node.initializer);
}

/** A field of an exported type. A field inside another field takes that field's unit: `waitMs: { p50: number }`. */
function isExportedNumberField(node: ts.Node): node is ts.PropertySignature {
  if (!ts.isPropertySignature(node) || !isNumberTypeNode(node.type)) return false;
  const declaration = ts.findAncestor(
    node,
    (ancestor) => ts.isInterfaceDeclaration(ancestor) || ts.isTypeAliasDeclaration(ancestor),
  );
  if (!declaration || !isExported(declaration)) return false;
  const outerField = ts.findAncestor(node.parent, ts.isPropertySignature);
  return !(
    outerField &&
    ts.isIdentifier(outerField.name) &&
    endsInUnitOrKind(outerField.name.text)
  );
}

/**
 * A term of any section passes, not only one of the file's own: the Board
 * draws `trafficFactor` and `replicas`, which the Simulation section writes.
 */
function unitOrKindFindings(
  file: SourceFile,
  contexts: GlossaryContext[],
  glossaryNames: ReadonlySet<string>,
): Finding[] {
  const context = contextForFile(file, contexts);
  if (!context || isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    const isSubject = isExportedNumberConstant(node) || isExportedNumberField(node);
    if (!isSubject || !ts.isIdentifier(node.name)) return [];
    const name = node.name.text;
    const isExempt = ts.isPropertySignature(node)
      ? UNIT_FROM_SIBLING_FIELDS.has(name)
      : isEpsilonName(name);
    const isGlossaryName = glossaryNames.has(name);
    if (isExempt || endsInUnitOrKind(name, context.unitWords) || isGlossaryName) return [];

    return [
      finding({
        ruleId: "CS017",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message: `\`${name}\` is a number with no unit, term or kind. A time ends in Ms, a rate in Rps and a size in Bytes or Units. A term of the glossary passes as the field writes it, such as \`errorRate\`. Each other number ends in Share, Ratio, Pct, Count, Index or Position.`,
        legacyKey: name,
      }),
    ];
  });
}

/** The terms of an `&&` or `||` chain, with each `!` and parenthesis taken off. */
function conditionTerms(expression: ts.Expression): ts.Expression[] {
  if (ts.isParenthesizedExpression(expression)) return conditionTerms(expression.expression);
  if (
    ts.isPrefixUnaryExpression(expression) &&
    expression.operator === ts.SyntaxKind.ExclamationToken
  )
    return conditionTerms(expression.operand);
  if (
    ts.isBinaryExpression(expression) &&
    (expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
      expression.operatorToken.kind === ts.SyntaxKind.BarBarToken)
  )
    return [...conditionTerms(expression.left), ...conditionTerms(expression.right)];
  return [expression];
}

function returnsValue(statement: ts.Statement): boolean {
  if (ts.isReturnStatement(statement)) return statement.expression !== undefined;
  return ts.isBlock(statement) && statement.statements.some(returnsValue);
}

/*
 * A switch is a parameter typed `boolean`, or defaulted to `true` or `false`,
 * that is a term of the condition of a ternary, or of an `if` whose branch
 * returns a value. A guard, `if (!flag) return;`, is not one, and a flag that a
 * function only passes on is not one either. A flag in an options object is
 * missed.
 */
function isBooleanParameter(parameter: ts.ParameterDeclaration): boolean {
  if (parameter.type) return parameter.type.kind === ts.SyntaxKind.BooleanKeyword;
  return parameter.initializer !== undefined && isBooleanLiteral(parameter.initializer);
}

function switchesOn(body: ts.Node, file: SourceFile, parameterName: string): boolean {
  const isTheParameter = (term: ts.Expression): boolean =>
    ts.isIdentifier(term) && term.text === parameterName;

  return walkAst(file, body).some((node) => {
    if (ts.isConditionalExpression(node))
      return conditionTerms(node.condition).some(isTheParameter);
    if (!ts.isIfStatement(node) || !returnsValue(node.thenStatement)) return false;
    return conditionTerms(node.expression).some(isTheParameter);
  });
}

/** The expression that a function returns, when its body is that expression and nothing else. */
function soleReturnedExpression(
  node: ts.ArrowFunction | ts.FunctionDeclaration | ts.FunctionExpression,
): ts.Expression | undefined {
  const { body } = node;
  if (!body) return undefined;
  if (!ts.isBlock(body)) return body;
  const [statement] = body.statements;
  return body.statements.length === 1 && statement && ts.isReturnStatement(statement)
    ? statement.expression
    : undefined;
}

/** `(tone) => TEXT_TONE[tone]`: the function adds a name and nothing else. */
function lookupWrapperFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    const isFunction =
      ts.isArrowFunction(node) || ts.isFunctionDeclaration(node) || ts.isFunctionExpression(node);
    if (!isFunction || node.parameters.length !== 1) return [];
    const [parameter] = node.parameters;
    const returned = soleReturnedExpression(node);
    if (!parameter || !ts.isIdentifier(parameter.name) || !returned) return [];
    if (!ts.isElementAccessExpression(returned)) return [];

    const isIndexedByParameter =
      ts.isIdentifier(returned.argumentExpression) &&
      returned.argumentExpression.text === parameter.name.text;
    const isConstantMap =
      ts.isIdentifier(returned.expression) && /^[A-Z][A-Z0-9_]*$/.test(returned.expression.text);
    if (!isIndexedByParameter || !isConstantMap) return [];

    return [
      finding({
        ruleId: "CS020",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message: `This function only looks up \`${returned.expression.text}\`. Export the map and index it where it is used.`,
      }),
    ];
  });
}

function flagParameterFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file)) return [];

  return walkAst(file).flatMap((node) => {
    const isFunctionWithBody =
      (ts.isFunctionDeclaration(node) ||
        ts.isFunctionExpression(node) ||
        ts.isArrowFunction(node) ||
        ts.isMethodDeclaration(node)) &&
      node.body !== undefined;
    if (!isFunctionWithBody) return [];

    const functionName = functionNameOf(node) ?? "(anonymous)";
    return node.parameters.flatMap((parameter) => {
      if (!ts.isIdentifier(parameter.name) || !isBooleanParameter(parameter)) return [];
      const parameterName = parameter.name.text;
      if (!node.body || !switchesOn(node.body, file, parameterName)) return [];

      return [
        finding({
          ruleId: "CS019",
          severity: "error",
          path: file.path,
          line: lineForNode(file, parameter),
          message: `\`${parameterName}\` switches \`${functionName}\` between two formulas. Make two functions, each named for its formula.`,
          legacyKey: `${functionName}(${parameterName})`,
        }),
      ];
    });
  });
}

/*
 * The words a function name may start with. The table and the five domain verbs
 * of `code-style.md`, "Lead With A Verb", then the domain verbs the product
 * owner accepted on 2026-12-10. A word that is to be renamed, or that waits for
 * a decision, is left out, so that a later "yes" shortens the legacy list.
 */
const FUNCTION_LEADING_WORDS = new Set(
  [
    "get create build parse format render read write fetch to from download",
    "is has can should use handle with without",
    "solve snap merge resolve forget assert require ensure",
    "add advance align allow announce answer apply arrange arrive ask attach attenuate",
    "bind bisect bring bundle cancel canonicalise capitalise carry checkout choose claim clamp",
    "classify clear collect combine commit compact compare connect copy count decode",
    "dedupe derive describe diff disconnect discover dispatch distribute drag drain draw duplicate",
    "encode enqueue evaluate exchange explain fade fail find finish fit flush focus",
    "forward grade import index infer init interpolate keep link list load map mark",
    "match memoise migrate mix move multiply normalise offer open pan patch pick place plan",
    "play post preview project propagate publish pull push rebase reconcile record redo reduce",
    "refine refresh release remove rename replay request reseed reset resize restack restart reverse revert",
    "run scale scan schedule select send serve set settle shift show hide sign splice split",
    "spread start stop stroke submit subscribe succeed summarise sweep switch sync take toggle",
    "trace try undo ungroup unproject unset visit wait walk wrap zoom",
  ]
    .join(" ")
    .split(" "),
);

/** Standard names from mathematics, as their first word: `log1p` is `log`, `fnv1a` is `fnv`. */
const MATHS_NAMES = new Set(
  (
    "exp normal pow median quantile atanh barycentre cn erlang exceedance fnv ln log " +
    "max midpoint lerp sum ease"
  ).split(" "),
);

/*
 * A boundary keeps the verbs of its library, which `code-style.md`, "Lead With
 * A Verb", lists. Each word passes only under its folder, and each name only
 * as the framework spells it.
 */
const VERB_BOUNDARY_FILES = new Set([
  "src/workspace/storage/durable-backend.ts",
  "src/workspace/storage/filesystem.ts",
  "src/workspace/storage/lightning-fs-default-backend.d.ts",
  "src/workspace/storage/lightning-fs-idb-backend.d.ts",
]);

const LIBRARY_VERBS: readonly { words: readonly string[]; folder: string }[] = [
  { words: ["delete", "clone"], folder: "src/workspace/storage/" },
  { words: ["destroy"], folder: "src/render/" },
  { words: ["check"], folder: "packages/kzkt/src/cli/" },
];

const LIBRARY_NAMES: readonly { names: readonly string[]; folder: string }[] = [
  { names: ["generateMetadata", "generateStaticParams", "generateViewport"], folder: "src/app/" },
  { names: ["plain", "ansi"], folder: "packages/kzkt/src/cli/terminal.ts" },
];

function isLibraryName(file: SourceFile, name: string, firstWord: string): boolean {
  const isLibraryVerb = LIBRARY_VERBS.some(
    ({ words, folder }) => file.path.startsWith(folder) && words.includes(firstWord),
  );
  const isExactName = LIBRARY_NAMES.some(
    ({ names, folder }) => file.path.startsWith(folder) && names.includes(name),
  );
  return isLibraryVerb || isExactName;
}

const COMPARISON_OPERATORS = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.InstanceOfKeyword,
  ts.SyntaxKind.InKeyword,
]);

const BOOLEAN_METHODS = new Set([
  "some",
  "every",
  "includes",
  "has",
  "startsWith",
  "endsWith",
  "test",
]);

function isBooleanExpression(expression: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(expression)) return isBooleanExpression(expression.expression);
  if (isBooleanLiteral(expression)) return true;
  if (
    ts.isPrefixUnaryExpression(expression) &&
    expression.operator === ts.SyntaxKind.ExclamationToken
  )
    return true;
  if (ts.isBinaryExpression(expression)) {
    const operator = expression.operatorToken.kind;
    if (COMPARISON_OPERATORS.has(operator)) return true;
    const isLogical =
      operator === ts.SyntaxKind.AmpersandAmpersandToken || operator === ts.SyntaxKind.BarBarToken;
    return (
      isLogical && isBooleanExpression(expression.left) && isBooleanExpression(expression.right)
    );
  }
  if (!ts.isCallExpression(expression)) return false;
  const callee = expression.expression;
  const calleeName = ts.isPropertyAccessExpression(callee)
    ? callee.name.text
    : ts.isIdentifier(callee)
      ? callee.text
      : "";
  if (BOOLEAN_METHODS.has(calleeName)) return true;
  return ["is", "has", "can", "should"].includes(identifierWords(calleeName)[0] ?? "");
}

function returnedExpressions(node: ts.Node): ts.Expression[] {
  if (ts.isReturnStatement(node)) return node.expression ? [node.expression] : [];
  if (ts.isFunctionLike(node)) return [];
  const found: ts.Expression[] = [];
  ts.forEachChild(node, (child) => {
    found.push(...returnedExpressions(child));
  });
  return found;
}

type FunctionWithBody =
  ts.FunctionDeclaration | ts.MethodDeclaration | ts.ArrowFunction | ts.FunctionExpression;

/** Read from the declared return type, or else from what each `return` gives. */
function returnsBoolean(signature: ts.SignatureDeclaration): boolean {
  if (signature.type)
    return (
      signature.type.kind === ts.SyntaxKind.BooleanKeyword || ts.isTypePredicateNode(signature.type)
    );
  const hasBody =
    ts.isFunctionDeclaration(signature) ||
    ts.isMethodDeclaration(signature) ||
    ts.isArrowFunction(signature) ||
    ts.isFunctionExpression(signature);
  const body = hasBody ? (signature satisfies FunctionWithBody).body : undefined;
  if (!body) return false;
  if (!ts.isBlock(body)) return isBooleanExpression(body);
  const returned = body.statements.flatMap(returnedExpressions);
  return returned.length > 0 && returned.every(isBooleanExpression);
}

/** `matchesNode` and `needsAttention` read as a sentence about their argument. */
function isThirdPersonPredicate(firstWord: string, signature: ts.SignatureDeclaration): boolean {
  const isThirdPerson =
    firstWord.length > 3 && firstWord.endsWith("s") && !firstWord.endsWith("ss");
  return isThirdPerson && returnsBoolean(signature);
}

interface DeclaredFunction {
  name: ts.Identifier;
  signature: ts.SignatureDeclaration;
}

function declaredFunction(node: ts.Node): DeclaredFunction | undefined {
  if (ts.isFunctionDeclaration(node))
    return node.name && node.body ? { name: node.name, signature: node } : undefined;
  if (ts.isMethodDeclaration(node) || ts.isMethodSignature(node)) {
    if (ts.isObjectLiteralExpression(node.parent) || !ts.isIdentifier(node.name)) return undefined;
    return { name: node.name, signature: node };
  }
  if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
    const initializer = node.initializer;
    const isFunction = ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer);
    return isFunction ? { name: node.name, signature: initializer } : undefined;
  }
  const isFunctionField =
    ts.isPropertySignature(node) && node.type !== undefined && ts.isFunctionTypeNode(node.type);
  if (
    isFunctionField &&
    ts.isIdentifier(node.name) &&
    node.type &&
    ts.isFunctionTypeNode(node.type)
  )
    return { name: node.name, signature: node.type };
  return undefined;
}

/*
 * A function by the name a caller writes. A method of an object literal is left
 * out: the interface it fills declares the name, and that one is checked. A
 * capital first letter is a component, a class or a route handler, and an `on`
 * prop is PR001's to name.
 */
const STANDARD_ALGORITHM_NAMES = new Set(["twoSum", "fastTwoSum", "twoProduct"]);

const RETIRED_LEADING_WORDS = new Map([
  [
    "compute",
    "The product owner retired `compute` on 2026-12-10: use `get` for a function that answers a question about its arguments, and `build` for one that makes a new thing.",
  ],
]);

function leadingVerbFindings(file: SourceFile): Finding[] {
  if (isTestOrStoryFile(file) || VERB_BOUNDARY_FILES.has(file.path)) return [];

  return walkAst(file).flatMap((node) => {
    const declared = declaredFunction(node);
    if (!declared) return [];

    const name = declared.name.text;
    if (/^[A-Z_$]/.test(name) || /^on[A-Z]/.test(name)) return [];
    const firstWord = identifierWords(name)[0] ?? "";
    if (FUNCTION_LEADING_WORDS.has(firstWord) || MATHS_NAMES.has(firstWord)) return [];
    if (STANDARD_ALGORITHM_NAMES.has(name)) return [];
    if (isLibraryName(file, name, firstWord)) return [];
    if (isThirdPersonPredicate(firstWord, declared.signature)) return [];

    return [
      finding({
        ruleId: "CS018",
        severity: "error",
        path: file.path,
        line: lineForNode(file, node),
        message:
          RETIRED_LEADING_WORDS.get(firstWord) ??
          `\`${name}\` does not start with a verb. \`code-style.md\`, "Lead With A Verb", gives the verbs and their meanings.`,
        legacyKey: name,
      }),
    ];
  });
}

const codeShapeRules: Rule[] = [
  {
    id: "CS001",
    family: "CS",
    description: "No broad any assertions.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap((file) =>
        lineFindings(
          file,
          "CS001",
          "error",
          // The negative lookahead is what keeps this off ENGLISH. `as any`
          // and `: any` are followed by punctuation or a line end in a type
          // position, and by a noun in a sentence — so "signs in as any
          // address" in JSX text is prose, not an assertion. `lineFindings`
          // already skips comments; JSX text is not a comment, and this rule's
          // own header calls a false positive here the worst kind.
          //
          // The one real construct it gives up is `as any as T`, which is a
          // double assertion and CS002's to catch.
          (line) => /\bas\s+any\b(?!\s+[a-z])|:\s*any\b(?!\s+[a-z])/.test(line),
          "Avoid `any`; use `unknown`, a schema, or a narrow type.",
        ),
      ),
  },
  {
    id: "CS002",
    family: "CS",
    description: "Double assertions are not used.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap((file) =>
        lineFindings(
          file,
          "CS002",
          "error",
          (line) => /\bas\s+unknown\s+as\b/.test(line),
          "Avoid double assertions; prefer a parser, type guard, or local adapter type.",
        ),
      ),
  },
  {
    id: "CS003",
    family: "CS",
    description: "eslint-disable comments need a reason.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap((file) =>
        anyLineFindings(
          file,
          "CS003",
          "error",
          (line) => /eslint-disable/.test(line) && !/\s--\s\S+/.test(line),
          "Add a reason after `--` so the disable documents the constraint.",
        ),
      ),
  },
  {
    id: "CS004",
    family: "CS",
    description: "Result discriminants use success/failure shape.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(resultShapeFindings),
  },
  {
    id: "CS005",
    family: "CS",
    description: "Comments do not document obvious mechanics.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(narrationCommentFindings),
  },
  {
    id: "CS006",
    family: "CS",
    description: "Exported functions use named parameter types.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(exportedInlineParamTypeFindings),
  },
  {
    id: "CS007",
    family: "CS",
    description: "Exported non-components declare return types.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(exportedReturnTypeFindings),
  },
  {
    id: "CS008",
    family: "CS",
    description: "TODO/FIXME comments carry owner/context.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(todoCommentFindings),
  },
  {
    id: "CS009",
    family: "CS",
    description: "Timing and round threshold literals are named.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(magicLiteralFindings),
  },
  {
    id: "CS010",
    family: "CS",
    description: "Extensible branches use typed registries.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(branchExtensibilityFindings),
  },
  {
    id: "CS011",
    family: "CS",
    description: "Files stay within the line budget.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(fileLineBudgetFindings),
  },
  {
    id: "CS012",
    family: "CS",
    description: "Long top-level functions are reported, not refused.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(functionLineBudgetFindings),
  },
  {
    id: "CS013",
    family: "CS",
    description: "Comments point at files that exist.",
    run: ({ repoRoot, sourceFiles }) => {
      const { paths, basenames } = repoInventory(repoRoot);
      return sourceFiles.flatMap((file) => commentPathFindings(file, paths, basenames));
    },
  },
  {
    id: "CS014",
    family: "CS",
    description: "Names finish themselves: no bare preposition, abbreviation or mechanism word.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(namingFindings),
  },
  {
    id: "CS015",
    family: "CS",
    description: "Four parameters of one primitive type take an object instead.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(positionalParameterFindings),
  },
  {
    id: "CS016",
    family: "CS",
    description: "A name in a context uses no word that its glossary section retires.",
    run: ({ repoRoot, sourceFiles }) => {
      const { contexts, problems } = readGlossary(repoRoot);
      return [...problems, ...sourceFiles.flatMap((file) => retiredWordFindings(file, contexts))];
    },
  },
  {
    id: "CS017",
    family: "CS",
    description:
      "An exported number in a context with a glossary section ends in its unit or its kind, or is a glossary term.",
    run: ({ repoRoot, sourceFiles }) => {
      const { contexts } = readGlossary(repoRoot);
      const glossaryNames = new Set(contexts.flatMap(({ currentNames }) => [...currentNames]));
      return sourceFiles.flatMap((file) => unitOrKindFindings(file, contexts, glossaryNames));
    },
  },
  {
    id: "CS018",
    family: "CS",
    description: "A function name starts with a verb.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(leadingVerbFindings),
  },
  {
    id: "CS019",
    family: "CS",
    description: "No boolean parameter switches a function between two formulas.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(flagParameterFindings),
  },
  {
    id: "CS020",
    family: "CS",
    description: "No function only wraps a lookup in a constant map.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(lookupWrapperFindings),
  },
  {
    id: "CS021",
    family: "CS",
    description: "The frame's text sizes come from the type scale.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => file.path.startsWith("src/"))
        .flatMap((file) =>
          lineFindings(
            file,
            "CS021",
            "error",
            (line) => /\btext-\[[\d.]/.test(line),
            "Use a step of the type scale (UI.md §8.1): text-xs, text-sm, text-base, text-xl or text-2xl. An arbitrary size such as `text-[13px]` makes a sixth step that nothing else uses.",
          ),
        ),
  },
  {
    id: "CS022",
    family: "CS",
    description: "Screens do not show the message of a thrown error.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(rawErrorTextFindings),
  },
];

const reactComponentRules: Rule[] = [
  {
    id: "RC001",
    family: "RC",
    description: "Exported components use named function declarations.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => file.path.endsWith(".tsx") && !file.path.startsWith("src/stories/"))
        .flatMap(exportedArrowComponentFindings),
  },
  {
    id: "RC002",
    family: "RC",
    description: "React.FC is not used.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap((file) =>
        lineFindings(
          file,
          "RC002",
          "error",
          (line) => /\bReact\.FC\b|\bFunctionComponent\b/.test(line),
          "Avoid `React.FC`; use a named props interface and a function declaration.",
        ),
      ),
  },
  {
    id: "RC003",
    family: "RC",
    description: "Exported components use component-named props.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => file.path.endsWith(".tsx") && !file.path.startsWith("src/stories/"))
        .flatMap(exportedComponentPropsFindings),
  },
  {
    id: "RC004",
    family: "RC",
    description: "Real forms use React Hook Form.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap(formConventionFindings).filter((item) => item.ruleId === "RC004"),
  },
  {
    id: "RC005",
    family: "RC",
    description: "React Hook Form uses Zod resolver.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap(formConventionFindings).filter((item) => item.ruleId === "RC005"),
  },
  {
    id: "RC008",
    family: "RC",
    description: "Component files keep props, primary component, then subcomponents ordered.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(componentFileOrderFindings),
  },
  {
    id: "RC009",
    family: "RC",
    description: "React APIs and types are imported by name.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(reactNamespaceFindings),
  },
];

const propRules: Rule[] = [
  {
    id: "PR001",
    family: "PR",
    description: "Void callback props use onEvent names.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => file.path.endsWith(".tsx"))
        .flatMap(propsSignatureFindings)
        .filter((item) => item.ruleId === "PR001"),
  },
  {
    id: "PR002",
    family: "PR",
    description: "Boolean props use predicate names.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => file.path.endsWith(".tsx"))
        .flatMap(propsSignatureFindings)
        .filter((item) => item.ruleId === "PR002"),
  },
  {
    id: "PR003",
    family: "PR",
    description: "Boolean locals use predicate names.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(localBooleanNameFindings),
  },
  {
    id: "PR004",
    family: "PR",
    description: "A condition of three terms or more is named before it branches.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(complexConditionFindings),
  },
  {
    id: "PR005",
    family: "PR",
    description: "Inline JSX callbacks stay tiny.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(inlineCallbackFindings),
  },
  {
    id: "PR006",
    family: "PR",
    description: "A JSX prop takes a named value, not a call.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(propCallFindings),
  },
];

const storeRules: Rule[] = [
  {
    id: "ST001",
    family: "ST",
    description: "Zustand components select explicit slices.",
    /**
     * Written before the store existed, against a guessed API: it flagged any
     * argument-less `useDesignStore()`. The store that shipped uses that name for
     * the *handle* — no subscription at all, which is how `save-button.tsx`
     * reads the design at click time without re-rendering on every command — so
     * the rule fired on the exact pattern it wants.
     *
     * The fourth rule in this file to test a proxy for what it meant. The tell
     * each time was a rule naming an identifier rather than describing a shape.
     * What it actually cares about is a subscription that spans more than the
     * component needs, which is visible in the selector.
     */
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => !WHOLE_DESIGN_SUBSCRIBERS.has(file.path))
        .flatMap((file) =>
          lineFindings(
            file,
            "ST001",
            "error",
            (line) =>
              // `useDesign(s => s)` or `useDesign(s => s.design)` — the whole state
              // or the whole document, either of which re-renders on every edit.
              /\buseDesign\s*\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\1(\.design)?\s*\)/.test(line) ||
              // `useStore(store)` with no selector at all.
              /\buseStore\s*\(\s*[\w.]+\s*\)/.test(line),
            "Use a selector for the exact store slice needed by the component. Subscribing to the whole design re-renders the chrome on every command, which is the thing the dirty-set design exists to avoid.",
          ),
        ),
  },
  {
    id: "ST002",
    family: "ST",
    description: "Derived state is not mirrored in effects.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(derivedStateEffectFindings),
  },
  {
    id: "ST003",
    family: "ST",
    description: "Async pending UI uses transitions.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(manualPendingStateFindings),
  },
  {
    id: "ST004",
    family: "ST",
    description: "Custom hooks return named objects.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(hookTupleReturnFindings),
  },
];

const nextRules: Rule[] = [
  {
    id: "NX001",
    family: "NX",
    description: "Route client components do not read search params directly.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => file.path.startsWith("src/app/"))
        .flatMap((file) =>
          lineFindings(
            file,
            "NX001",
            "error",
            (line) => /\buseSearchParams\s*\(/.test(line),
            "Parse `searchParams` in the server page and pass typed props into the client component.",
          ),
        ),
  },
  {
    id: "NX002",
    family: "NX",
    description: "Route params and search params are parsed with Zod.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => file.path.startsWith("src/app/") && isRouteFile(file))
        .filter((file) => /\b(params|searchParams)\b/.test(file.content))
        .filter(
          (file) =>
            !/\.parse\s*\(|\.safeParse\s*\(|\bparseRouteParams\s*\(|\bparseSearchParams\s*\(/.test(
              file.content,
            ),
        )
        .map((file) =>
          finding({
            ruleId: "NX002",
            severity: "error",
            path: file.path,
            message: "Parse route params/searchParams with a Zod schema before use.",
          }),
        ),
  },
  {
    id: "NX003",
    family: "NX",
    description: "Server Action files are named honestly.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(serverActionConventionFindings),
  },
  {
    id: "NX004",
    family: "NX",
    description: "Client UI mutations prefer Server Actions.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(clientMutationFetchFindings),
  },
];

const accessibilityRules: Rule[] = [
  {
    id: "AX001",
    family: "AX",
    description: "Clickable non-interactive elements are keyboard reachable.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap(accessibilityFindings).filter((item) => item.ruleId === "AX001"),
  },
  {
    id: "AX002",
    family: "AX",
    description: "Images declare alt text.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap(accessibilityFindings).filter((item) => item.ruleId === "AX002"),
  },
  {
    id: "AX003",
    family: "AX",
    description: "Icon-only buttons have accessible names.",
    run: ({ sourceFiles }) =>
      sourceFiles.flatMap(accessibilityFindings).filter((item) => item.ruleId === "AX003"),
  },
];

const zodBoundaryRules: Rule[] = [
  {
    id: "ZD001",
    family: "ZD",
    description: "Raw JSON consumption is isolated to the parser helper.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter(
          (file) =>
            !file.path.endsWith(".test.ts") &&
            !file.path.endsWith(".test.tsx") &&
            !JSON_BOUNDARY_MODULES.has(file.path),
        )
        .flatMap((file) =>
          lineFindings(
            file,
            "ZD001",
            "error",
            (line) =>
              /\.json\s*\(/.test(line) &&
              !/Response\.json\s*\(/.test(line) &&
              !/NextResponse\.json\s*\(/.test(line) &&
              // Already parsed, right here: `Payload.parse(await response.json())`.
              // The rule wants JSON that reaches product code unparsed, and
              // "calls .json()" was a proxy for that — it flagged the fixed
              // version as loudly as the broken one.
              !/\.(?:safeParse|parse)\s*\(/.test(line),
            "Parse JSON boundary data through a Zod schema before product code consumes it.",
          ),
        ),
  },
  {
    id: "ZD002",
    family: "ZD",
    description: "Static JSON imports are parsed with Zod.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(staticJsonBoundaryFindings),
  },
];

/** The Base UI menu primitives, and the shadcn parts that wrapped them. */
const MENU_PRIMITIVE_IMPORT =
  /\bfrom\s+["'](@base-ui\/react\/(menu|menubar|select|context-menu)|@\/components\/ui\/(dropdown-menu|context-menu))["']/;

const boundaryRules: Rule[] = [
  {
    id: "BD001",
    family: "BD",
    description: "Server components do not reach the renderer.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter(
          (file) =>
            file.path.startsWith("src/") &&
            !file.path.startsWith("src/render/") &&
            // Storybook stories are never part of the Next.js app — `main.ts`
            // only globs `src/**/*.stories.tsx` into Vite, so nothing here
            // ever reaches a Next.js prerender for this rule to protect.
            !file.path.startsWith("src/stories/") &&
            !isUseClientFile(file),
        )
        .flatMap((file) =>
          lineFindings(
            file,
            "BD001",
            "error",
            (line) => /\bfrom\s+["']@\/render\//.test(line),
            "Pixi touches `window` at import, so a server component that reaches `@/render` breaks prerender. Go through a Client Component that loads the board with `next/dynamic` and `ssr: false`.",
          ),
        ),
  },
  {
    id: "BD002",
    family: "BD",
    description: "Server-only modules declare themselves server-only.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter((file) => SERVER_ONLY_MODULES.has(file.path))
        .filter((file) => !/^import\s+["']server-only["'];/m.test(file.content))
        .map((file) =>
          finding({
            ruleId: "BD002",
            severity: "error",
            path: file.path,
            message:
              'Start this module with `import "server-only";` — a build error if it ever reaches a client component, which is stronger than a lint rule.',
          }),
        ),
  },
  {
    id: "BD004",
    family: "BD",
    description: "Only the env module reads process.env.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(environmentReadFindings),
  },
  {
    id: "BD005",
    family: "BD",
    description: "Only the ladder calls the plain solve.",
    run: ({ sourceFiles }) => sourceFiles.flatMap(plainSolveImportFindings),
  },
  {
    id: "BD006",
    family: "BD",
    description: "A menu is a ChooseMenu or an ActionMenu.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter(
          (file) => file.path.startsWith("src/") && !file.path.startsWith("src/components/ui/"),
        )
        .flatMap((file) =>
          lineFindings(
            file,
            "BD006",
            "error",
            (line) => MENU_PRIMITIVE_IMPORT.test(line),
            "Choose with `ChooseMenu` and act with `ActionMenu` or `ActionContextMenu`, from `@/components/ui`. A menu built from the primitives is a third kind, and UI.md §8.13 has two.",
          ),
        ),
  },
  {
    id: "BD003",
    family: "BD",
    description: "The path allow-lists above name files that exist.",
    /*
     * The guard on the guard, and it earned itself: `SERVER_ONLY_MODULES` was
     * carrying four paths to deleted files, so BD002 read as covering eight
     * modules and covered four. A list of paths degrades silently — nothing
     * fails, the check just quietly stops checking — which is the same shape as
     * an ESLint glob matching nothing, and worse here because the checker is
     * what the repo trusts to catch that.
     *
     * Both sets, because they fail the same way for the same reason.
     */
    run: ({ repoRoot }) =>
      [...SERVER_ONLY_MODULES, ...JSON_BOUNDARY_MODULES, ...PLAIN_SOLVE_MODULES, ENV_MODULE]
        .filter((listed) => {
          /*
           * The filesystem rather than `sourceFiles`, which walks `src` and
           * `packages/kzkt/src` only — a list could name something outside
           * those and this rule would call it missing.
           *
           * And skipped entirely when the tree the entry lives in is absent,
           * because then the repository being scanned is not the one the list
           * describes. Without that, every fixture in
           * `check-code-style.false-positives.test.ts` would report eight of
           * these, which is the crying-wolf failure this rule exists to
           * prevent, committed by the rule itself.
           */
          const tree = listed.split("/").slice(0, 2).join("/");
          if (!existsSync(path.resolve(repoRoot, tree))) return false;

          return !existsSync(path.resolve(repoRoot, listed));
        })
        .map((listed) =>
          finding({
            ruleId: "BD003",
            severity: "error",
            path: "scripts/check-code-style.ts",
            message: `\`${listed}\` is allow-listed here and does not exist. Delete the entry — a list naming a deleted file reads as enforcement and is not.`,
          }),
        ),
  },
];

/**
 * `no-restricted-imports` in `eslint.config.ts` fences `engine/` at the
 * import level — it cannot see a call. `new-design.ts` shipped `crypto
 * .randomUUID()` inside `engine/` for exactly that reason: invariant 1 says
 * no unseeded RNG anywhere in `engine/`, and nothing mechanical was watching
 * for it. This is the line-level check that would have caught it.
 */
const purityRules: Rule[] = [
  {
    id: "PU001",
    family: "PU",
    description: "The engine stays pure — no clock, no RNG, no I/O, no storage.",
    run: ({ sourceFiles }) =>
      sourceFiles
        .filter(
          (file) =>
            file.path.startsWith("packages/kzkt/src/") &&
            !file.path.startsWith("packages/kzkt/src/cli/"),
        )
        .flatMap((file) =>
          lineFindings(
            file,
            "PU001",
            "error",
            (line) =>
              /\bDate\.now\s*\(/.test(line) ||
              /\bnew\s+Date\s*\(/.test(line) ||
              /\bMath\.random\s*\(/.test(line) ||
              /\bcrypto\.randomUUID\s*\(/.test(line) ||
              /\bfetch\s*\(/.test(line) ||
              /\blocalStorage\b/.test(line) ||
              /\bsessionStorage\b/.test(line) ||
              /\bindexedDB\b/.test(line),
            "The engine (packages/kzkt/src, except cli/) must stay pure (invariant 1) — no clock, no RNG, no I/O, no ambient storage. Take the value as an argument instead: ids arrive on the command, timestamps and randomness arrive from the caller.",
          ),
        ),
  },
];

export const RULES: Rule[] = [
  ...codeShapeRules,
  ...reactComponentRules,
  ...propRules,
  ...storeRules,
  ...nextRules,
  ...zodBoundaryRules,
  ...accessibilityRules,
  ...boundaryRules,
  ...purityRules,
];

function selectedRules(families?: Set<RuleFamily>): Rule[] {
  if (!families || families.size === 0) return RULES;
  return RULES.filter((rule) => families.has(rule.family));
}

/**
 * The legacy list: what a rule found on the day that it landed. `code-style.md`,
 * "The Legacy List", gives the reasons.
 */
const LEGACY_LIST_PATH = "scripts/check-code-style.legacy.json";

const LegacyList = z.record(
  z.string(),
  z.record(z.string(), z.record(z.string(), z.number().int().positive())),
);
type LegacyList = z.infer<typeof LegacyList>;

interface LegacyEntry {
  ruleId: string;
  path: string;
  key: string;
  listedCount: number;
}

/** The rules that ran, and the files that they read. No paths is the whole tree. */
interface LegacyScope {
  ruleIds: Set<string>;
  paths?: Set<string>;
}

function readLegacyList(repoRoot: string): LegacyList {
  const absolutePath = path.join(repoRoot, LEGACY_LIST_PATH);
  if (!existsSync(absolutePath)) return {};
  return LegacyList.parse(JSON.parse(readFileSync(absolutePath, "utf-8")));
}

function legacyEntries(legacy: LegacyList): LegacyEntry[] {
  return Object.entries(legacy).flatMap(([ruleId, files]) =>
    Object.entries(files).flatMap(([filePath, keys]) =>
      Object.entries(keys).map(([key, listedCount]) => ({
        ruleId,
        path: filePath,
        key,
        listedCount,
      })),
    ),
  );
}

const legacyEntryId = (ruleId: string, filePath: string, key: string): string =>
  [ruleId, filePath, key].join("\u0000");

const legacyIdOf = (item: Finding): string =>
  legacyEntryId(item.ruleId, item.path, item.legacyKey ?? "");

function countByLegacyId(findings: Finding[]): Map<string, number> {
  return findings.reduce((counts, item) => {
    const id = legacyIdOf(item);
    return counts.set(id, (counts.get(id) ?? 0) + 1);
  }, new Map<string, number>());
}

function staleLegacyFindings(
  legacy: LegacyList,
  foundCounts: Map<string, number>,
  scope: LegacyScope,
): Finding[] {
  return legacyEntries(legacy).flatMap((entry) => {
    const isInScope =
      scope.ruleIds.has(entry.ruleId) && (scope.paths === undefined || scope.paths.has(entry.path));
    const foundCount = foundCounts.get(legacyEntryId(entry.ruleId, entry.path, entry.key)) ?? 0;
    if (!isInScope || foundCount >= entry.listedCount) return [];

    const subject = entry.key === "" ? "this file" : `\`${entry.key}\` in this file`;
    return [
      finding({
        ruleId: entry.ruleId,
        severity: "error",
        path: entry.path,
        message: `The legacy list holds ${subject} ${entry.listedCount} times, and ${entry.ruleId} finds it ${foundCount} times. Run \`pnpm check:style-rules --prune-legacy\`: the list only gets shorter.`,
      }),
    ];
  });
}

function applyLegacyList(findings: Finding[], legacy: LegacyList, scope: LegacyScope): Finding[] {
  const seenCounts = new Map<string, number>();
  const listed = findings.map((item) => {
    const id = legacyIdOf(item);
    const seenCount = (seenCounts.get(id) ?? 0) + 1;
    seenCounts.set(id, seenCount);
    const listedCount = legacy[item.ruleId]?.[item.path]?.[item.legacyKey ?? ""] ?? 0;
    if (seenCount > listedCount) return item;
    return { ...item, severity: "info" as const, message: `${item.message} [legacy list]` };
  });

  return [...listed, ...staleLegacyFindings(legacy, countByLegacyId(findings), scope)];
}

function collectFindings(repoRoot: string, sourceFiles: SourceFile[], rules: Rule[]): Finding[] {
  const context: CheckContext = { repoRoot, sourceFiles };
  return rules.flatMap((rule) => rule.run(context));
}

export function runChecks(options: RunOptions): Finding[] {
  const repoRoot = path.resolve(options.repoRoot);
  const sourceFiles = sourceFilesForOptions(repoRoot, options.paths ?? []);
  const rules = selectedRules(options.families);
  const isWholeTree = (options.paths ?? []).length === 0;
  const scope: LegacyScope = {
    ruleIds: new Set(rules.map((rule) => rule.id)),
    ...(isWholeTree ? {} : { paths: new Set(sourceFiles.map((file) => file.path)) }),
  };

  return applyLegacyList(
    collectFindings(repoRoot, sourceFiles, rules),
    readLegacyList(repoRoot),
    scope,
  ).sort((a, b) =>
    `${a.path}:${a.line ?? 0}:${a.ruleId}`.localeCompare(`${b.path}:${b.line ?? 0}:${b.ruleId}`),
  );
}

const sortedByKey = <Value>(record: Record<string, Value>): [string, Value][] =>
  Object.entries(record).sort(([left], [right]) => left.localeCompare(right));

/**
 * Lowers each legacy entry to what the whole tree still finds, drops an entry
 * at zero, and writes the file in key order. It cannot raise a count or add an
 * entry.
 */
export function pruneLegacyList(repoRoot: string): number {
  const root = path.resolve(repoRoot);
  const legacy = readLegacyList(root);
  const foundCounts = countByLegacyId(
    collectFindings(root, sourceFilesForOptions(root, []), RULES),
  );

  const keptEntries = legacyEntries(legacy).map((entry) => ({
    ...entry,
    keptCount: Math.min(
      entry.listedCount,
      foundCounts.get(legacyEntryId(entry.ruleId, entry.path, entry.key)) ?? 0,
    ),
  }));
  const pruned = keptEntries.reduce<LegacyList>((list, entry) => {
    if (entry.keptCount === 0) return list;
    const files = list[entry.ruleId] ?? {};
    const keys = files[entry.path] ?? {};
    return {
      ...list,
      [entry.ruleId]: { ...files, [entry.path]: { ...keys, [entry.key]: entry.keptCount } },
    };
  }, {});
  const sorted = Object.fromEntries(
    sortedByKey(pruned).map(([ruleId, files]) => [
      ruleId,
      Object.fromEntries(
        sortedByKey(files).map(([filePath, keys]) => [
          filePath,
          Object.fromEntries(sortedByKey(keys)),
        ]),
      ),
    ]),
  );

  writeFileSync(path.join(root, LEGACY_LIST_PATH), `${JSON.stringify(sorted, null, 2)}\n`, "utf-8");
  return keptEntries.reduce((removed, entry) => removed + entry.listedCount - entry.keptCount, 0);
}

export function summarize(findings: Finding[]): {
  total: number;
  bySeverity: Record<Severity, number>;
  byRule: Record<string, number>;
} {
  const bySeverity = SEVERITIES.reduce<Record<Severity, number>>(
    (counts, severity) => ({ ...counts, [severity]: 0 }),
    { error: 0, warn: 0, info: 0 },
  );

  return findings.reduce(
    (summary, item) => ({
      total: summary.total + 1,
      bySeverity: {
        ...summary.bySeverity,
        [item.severity]: summary.bySeverity[item.severity] + 1,
      },
      byRule: {
        ...summary.byRule,
        [item.ruleId]: (summary.byRule[item.ruleId] ?? 0) + 1,
      },
    }),
    { total: 0, bySeverity, byRule: {} as Record<string, number> },
  );
}

export function formatText(findings: Finding[]): string {
  if (findings.length === 0) return "No code-style findings.\n";

  const summary = summarize(findings);
  const sections = SEVERITIES.flatMap((severity) => {
    const bucket = findings.filter((item) => item.severity === severity);
    if (bucket.length === 0) return [];

    return [
      `\n=== ${severity.toUpperCase()} (${bucket.length}) ===`,
      ...bucket.map((item) => {
        const location = item.line ? `${item.path}:${item.line}` : item.path;
        return `  [${item.ruleId}] ${location}: ${item.message}`;
      }),
    ];
  });

  const ruleSummary = Object.entries(summary.byRule)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([ruleId, count]) => `  ${ruleId}: ${count}`);

  return [
    ...sections,
    "\n=== Rule summary ===",
    ...ruleSummary,
    `\nTotal: ${summary.total} (${summary.bySeverity.error} error, ${summary.bySeverity.warn} warn, ${summary.bySeverity.info} info)`,
    "",
  ].join("\n");
}

export function formatJson(findings: Finding[]): string {
  return JSON.stringify(
    {
      summary: summarize(findings),
      findings,
    },
    null,
    2,
  );
}

export function hasFailingFindings(findings: Finding[], failOnWarn: boolean): boolean {
  return findings.some(
    (item) => item.severity === "error" || (failOnWarn && item.severity === "warn"),
  );
}

function parseFamily(value: string): RuleFamily {
  const normalized = value.toUpperCase();
  if (RULE_FAMILIES.includes(normalized as RuleFamily)) return normalized as RuleFamily;
  throw new Error(`Unknown rule family \`${value}\`. Expected one of: ${RULE_FAMILIES.join(", ")}`);
}

function parseOutputFormat(value: string): OutputFormat {
  if (value === "text" || value === "json") return value;
  throw new Error("`--format` must be `text` or `json`.");
}

function parseArgs(
  args: string[],
  options: CliOptions = {
    format: "text",
    failOnWarn: false,
    quiet: false,
    pruneLegacy: false,
    families: new Set<RuleFamily>(),
    paths: [],
  },
): CliOptions {
  const [arg, ...rest] = args;
  if (!arg) return options;

  if (arg === "--") {
    return parseArgs(rest, options);
  }

  if (arg === "--format") {
    const [value, ...tail] = rest;
    if (!value) throw new Error("`--format` requires a value.");
    return parseArgs(tail, { ...options, format: parseOutputFormat(value) });
  }

  if (arg === "--family" || arg === "-f") {
    const [value, ...tail] = rest;
    if (!value) throw new Error("`--family` requires a value.");
    return parseArgs(tail, {
      ...options,
      families: new Set([...options.families, parseFamily(value)]),
    });
  }

  if (arg === "--fail-on-warn") {
    return parseArgs(rest, { ...options, failOnWarn: true });
  }

  if (arg === "--quiet" || arg === "-q") {
    return parseArgs(rest, { ...options, quiet: true });
  }

  if (arg === "--prune-legacy") {
    return parseArgs(rest, { ...options, pruneLegacy: true });
  }

  if (arg === "--help" || arg === "-h") {
    throw new Error(
      [
        "Usage: tsx scripts/check-code-style.ts [--format text|json] [--family FAMILY] [--fail-on-warn] [--quiet] [--prune-legacy] [paths...]",
        `Families: ${RULE_FAMILIES.join(", ")}`,
      ].join("\n"),
    );
  }

  if (arg.startsWith("-")) throw new Error(`Unknown option \`${arg}\`.`);
  return parseArgs(rest, { ...options, paths: [...options.paths, arg] });
}

function main(): number {
  try {
    const options = parseArgs(process.argv.slice(2));
    if (options.pruneLegacy) {
      if (options.families.size > 0 || options.paths.length > 0)
        throw new Error(
          "`--prune-legacy` reads the whole tree, so it takes no family and no path.",
        );
      const removedCount = pruneLegacyList(process.cwd());
      process.stdout.write(`Removed ${removedCount} findings from the legacy list.\n`);
      return 0;
    }

    const findings = runChecks({
      repoRoot: process.cwd(),
      families: options.families,
      paths: options.paths,
    });

    const failing = hasFailingFindings(findings, options.failOnWarn);

    if (!options.quiet || failing) {
      process.stdout.write(options.format === "json" ? formatJson(findings) : formatText(findings));
    }

    return failing ? 1 : 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    return 2;
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exitCode = main();
}
