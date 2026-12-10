import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const repositoryRoot = path.resolve(import.meta.dirname, "..");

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

const deadAnchors = allLinks.filter((link) => {
  const { resolvedPath, anchor } = resolveTarget(link);
  if (anchor === undefined || !resolvedPath.endsWith(".md") || !trackedFileSet.has(resolvedPath))
    return false;
  return !anchorsByFile.get(resolvedPath)?.has(decodeURIComponent(anchor).toLowerCase());
});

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

  it("reports a link whose file is missing", () => {
    const link = { file: "README.md", line: 1, target: "docs/does-not-exist.md" };
    const { resolvedPath } = resolveTarget(link);

    expect(trackedFileSet.has(resolvedPath)).toBe(false);
    expect(trackedDirectorySet.has(resolvedPath)).toBe(false);
  });
});
