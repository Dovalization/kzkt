import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "..", "..");

/**
 * Links with no clear target, as `file:line: target`. A new entry needs a
 * reason in the commit that adds it, and an entry that starts to resolve fails
 * the suite until it is removed.
 */
const knownUnresolvedLinks: readonly string[] = [];

interface Link {
  readonly file: string;
  readonly line: number;
  readonly target: string;
}

const trackedFiles = execFileSync("git", ["ls-files"], { cwd: repositoryRoot, encoding: "utf8" })
  .split("\n")
  .filter((file) => file !== "");
const trackedFileSet = new Set(trackedFiles);
const trackedDirectorySet = new Set(
  trackedFiles.flatMap((file) =>
    path
      .dirname(file)
      .split("/")
      .map((_, index, parts) => parts.slice(0, index + 1).join("/"))
      .filter((directory) => directory !== "."),
  ),
);
const markdownFiles = trackedFiles.filter((file) => file.endsWith(".md"));

interface MarkdownLine {
  readonly line: number;
  readonly text: string;
}

function linesOutsideCodeFences(markdown: string): MarkdownLine[] {
  const fenceState = { open: null as string | null };
  return markdown.split("\n").flatMap((text, index) => {
    const fence = /^\s*(```+|~~~+)/.exec(text)?.[1]?.[0];
    if (fence !== undefined) {
      fenceState.open =
        fenceState.open === null ? fence : fenceState.open === fence ? null : fenceState.open;
      return [];
    }
    return fenceState.open === null ? [{ line: index + 1, text }] : [];
  });
}

function headingSlug(heading: string): string {
  return heading
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]+>/g, "")
    .replace(/`([^`]*)`/g, "$1")
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\- _]/gu, "")
    .replace(/ /g, "-");
}

function anchorsOf(markdown: string): Set<string> {
  const timesSeen = new Map<string, number>();
  const anchors = new Set<string>();
  for (const { text } of linesOutsideCodeFences(markdown)) {
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(text)?.[1];
    if (heading === undefined) continue;
    const slug = headingSlug(heading);
    const before = timesSeen.get(slug) ?? 0;
    timesSeen.set(slug, before + 1);
    anchors.add(before === 0 ? slug : `${slug}-${before}`);
  }
  for (const explicit of markdown.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) {
    const anchor = explicit[1];
    if (anchor !== undefined) anchors.add(anchor);
  }
  return anchors;
}

function relativeLinksOf(file: string, markdown: string): Link[] {
  return linesOutsideCodeFences(markdown).flatMap(({ line, text }) => {
    const withoutInlineCode = text.replace(/`[^`]*`/g, (span) => " ".repeat(span.length));
    const inlineTargets = [
      ...withoutInlineCode.matchAll(/!?\[[^\]]*\]\(\s*(<[^>]*>|[^)\s]+)(?:\s+"[^"]*")?\s*\)/g),
    ].map((match) => match[1]);
    const definitionTarget = /^\s{0,3}\[[^\]]+\]:\s*(\S+)/.exec(withoutInlineCode)?.[1];
    return [...inlineTargets, definitionTarget]
      .filter((target): target is string => target !== undefined)
      .map((target) => target.replace(/^<|>$/g, ""))
      .filter((target) => !/^[a-z][a-z0-9+.-]*:/i.test(target))
      .map((target) => ({ file, line, target }));
  });
}

function resolveTarget(link: Link): { resolvedPath: string; anchor: string | undefined } {
  const [pathPart = "", anchor] = link.target.split("#");
  const resolvedPath =
    pathPart === ""
      ? link.file
      : pathPart.startsWith("/")
        ? pathPart.slice(1)
        : path.posix.join(path.posix.dirname(link.file), decodeURIComponent(pathPart));
  return { resolvedPath: path.posix.normalize(resolvedPath).replace(/\/$/, ""), anchor };
}

const anchorsByFile = new Map(
  markdownFiles.map((file) => [
    file,
    anchorsOf(readFileSync(path.join(repositoryRoot, file), "utf8")),
  ]),
);
const allLinks = markdownFiles.flatMap((file) =>
  relativeLinksOf(file, readFileSync(path.join(repositoryRoot, file), "utf8")),
);

function describeLink(link: Link): string {
  return `${link.file}:${link.line}: ${link.target}`;
}

const deadLinks = allLinks.filter((link) => {
  const { resolvedPath } = resolveTarget(link);
  return !trackedFileSet.has(resolvedPath) && !trackedDirectorySet.has(resolvedPath);
});

function isDeadAnchor(link: Link, anchors: ReadonlyMap<string, Set<string>>): boolean {
  const { resolvedPath, anchor } = resolveTarget(link);
  if (anchor === undefined || !resolvedPath.endsWith(".md") || !trackedFileSet.has(resolvedPath))
    return false;
  return !anchors.get(resolvedPath)?.has(decodeURIComponent(anchor).toLowerCase());
}

const deadAnchors = allLinks.filter((link) => isDeadAnchor(link, anchorsByFile));

interface PathMention {
  readonly file: string;
  readonly line: number;
  readonly mention: string;
}

/**
 * Paths of the repository that a sentence names in backticks, such as `src/board/picking.ts`.
 * A name with no slash, a glob, a placeholder, a route or a schema line such as `kzkt/design@1` is
 * not a path of the tree, so it is left out.
 */
function pathMentionsOf(file: string, markdown: string): PathMention[] {
  return linesOutsideCodeFences(markdown).flatMap(({ line, text }) =>
    [...text.matchAll(/`([^`\n]+)`/g)].flatMap((span) => {
      const mention = span[1]?.trim() ?? "";
      const bare = mention.replace(/[:#]\d+(-\d+)?$/, "").replace(/#.*$/, "");
      const isSchemaLine = /^[a-z]+\/[a-z]+@\d+$/.test(bare);
      const isNotPath =
        /[\s*<>{}|$()]|^https?:|\.\.\.|…/.test(bare) || !bare.includes("/") || isSchemaLine;
      if (isNotPath) return [];
      return [{ file, line, mention: bare.replace(/^\.\//, "") }];
    }),
  );
}

function pathExists(mention: string): boolean {
  const [first = ""] = mention.split("/");
  const aliased =
    first === "@"
      ? `src/${mention.slice(2)}`
      : first === "kzkt"
        ? `packages/kzkt/src/${mention.slice(5)}`
        : mention;
  const root = aliased.replace(/\/$/, "");
  return (
    trackedDirectorySet.has(root) ||
    ["", ".ts", ".tsx", ".json", ".css", "/index.ts"].some((ending) =>
      trackedFileSet.has(root + ending),
    )
  );
}

const topFolders = new Set(trackedFiles.map((file) => file.split("/")[0]));
const missingPaths = markdownFiles.flatMap((file) =>
  pathMentionsOf(file, readFileSync(path.join(repositoryRoot, file), "utf8")).filter(
    ({ mention }) =>
      (topFolders.has(mention.split("/")[0]) || /^(@|kzkt)\//.test(mention)) &&
      !pathExists(mention),
  ),
);

const knownMissingPaths: readonly string[] = JSON.parse(
  readFileSync(path.join(import.meta.dirname, "docs-links.known-paths.json"), "utf8"),
);

function describePath(entry: PathMention): string {
  return `${entry.file}: ${entry.mention}`;
}

describe("relative links in tracked markdown files", () => {
  it("reads every markdown file and finds links in them", () => {
    expect(markdownFiles.length).toBeGreaterThan(100);
    expect(allLinks.length).toBeGreaterThan(0);
  });

  it("resolves every link to a tracked file or folder", () => {
    const unexpected = deadLinks
      .map(describeLink)
      .filter((entry) => !knownUnresolvedLinks.includes(entry));

    expect(unexpected).toEqual([]);
  });

  it("resolves every #anchor to a heading of the file it points at", () => {
    const unexpected = deadAnchors
      .map(describeLink)
      .filter((entry) => !knownUnresolvedLinks.includes(entry));

    expect(unexpected).toEqual([]);
  });

  it("names only paths that exist in prose, apart from the records on the known list", () => {
    const unexpected = missingPaths
      .map(describePath)
      .filter((entry) => !knownMissingPaths.includes(entry));

    expect(unexpected).toEqual([]);
  });

  it("keeps no entry on the known path list that now exists or is no longer written", () => {
    const stillMissing = new Set(missingPaths.map(describePath));

    expect(knownMissingPaths.filter((entry) => !stillMissing.has(entry))).toEqual([]);
  });

  it("keeps no entry on the known list that now resolves", () => {
    const stillUnresolved = new Set([...deadLinks, ...deadAnchors].map(describeLink));

    expect(knownUnresolvedLinks.filter((entry) => !stillUnresolved.has(entry))).toEqual([]);
  });
});

describe("the link checker itself", () => {
  const sample = [
    "# A title with `code`",
    "",
    "## Repeat",
    "## Repeat",
    "```md",
    "# not a heading",
    "[not a link](missing.md)",
    "```",
    "See [one](other.md#repeat-1), [two](<spaced name.md>), `[inline](code.md)` and [web](https://example.com).",
    "[reference]: docs/guide.md#a-title-with-code",
  ].join("\n");

  it("slugs headings the way GitHub does, and numbers repeats", () => {
    expect(anchorsOf(sample)).toEqual(new Set(["a-title-with-code", "repeat", "repeat-1"]));
  });

  it("skips code fences, inline code and absolute URLs, and reads reference definitions", () => {
    expect(relativeLinksOf("a.md", sample).map((link) => link.target)).toEqual([
      "other.md#repeat-1",
      "spaced name.md",
      "docs/guide.md#a-title-with-code",
    ]);
  });

  it("resolves a target against the folder of the file that holds it", () => {
    const link = { file: "docs/adr/001.md", line: 1, target: "../reference/MODEL.md#a" };

    expect(resolveTarget(link)).toEqual({ resolvedPath: "docs/reference/MODEL.md", anchor: "a" });
  });

  it("reports an anchor that no heading has, and the plant is in the sample", () => {
    const anchors = new Map([["README.md", anchorsOf("# Real heading")]]);
    const planted = { file: "README.md", line: 1, target: "#no-such-heading" };
    const control = { file: "README.md", line: 1, target: "#real-heading" };

    expect(planted.target).toBe("#no-such-heading");
    expect(isDeadAnchor(planted, anchors)).toBe(true);
    expect(isDeadAnchor(control, anchors)).toBe(false);
  });

  it("reads a path out of a backtick span, and skips a glob, a placeholder and a bare name", () => {
    const markdown =
      "See `src/board/picking.ts:12`, `src/*/storage/**`, `src/<name>.ts` and `picking.ts`.";

    expect(pathMentionsOf("a.md", markdown).map((entry) => entry.mention)).toEqual([
      "src/board/picking.ts",
    ]);
    expect(pathExists("src/board/picking.ts")).toBe(true);
    expect(pathExists("src/board/no-such-file.ts")).toBe(false);
  });

  it("reports a link whose file is missing", () => {
    const link = { file: "README.md", line: 1, target: "docs/does-not-exist.md" };
    const { resolvedPath } = resolveTarget(link);

    expect(trackedFileSet.has(resolvedPath)).toBe(false);
    expect(trackedDirectorySet.has(resolvedPath)).toBe(false);
  });
});
