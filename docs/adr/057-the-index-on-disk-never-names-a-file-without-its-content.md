---
status: accepted
date: 2026-12-24
deciders:
  - Guilherme Doval
related:
  - ADR-047
  - ADR-056
tags:
  - storage
  - git
---

# ADR-057: The index on disk never names a file without its content

## Context

A design in this browser is a git repository on LightningFS, which keeps files in IndexedDB. It puts
the content of each file in the database, and one record holds the index: the tree of names, sizes
and inodes. The index is in memory, and it goes to disk later than the content.

A browser with no space left refuses a write. An experiment refused each write of an edit and its
commit in turn. Then it gave the space back, tried again, and read the database as a reload does. In
Chromium 151, 6 of 20 cases ended right. The others had one of three faults:

- **An object with no content.** The name of a file whose content was refused stayed in the index.
  Git does not write an object that is there already. So the second try said that it worked, and the
  commit named an object that did not exist.
- **A branch with no commit.** Git wrote over the file of the branch before the index had the new
  objects. A refused save of the index then left the branch at a commit that a reload did not find.
- **An error that never ended.** LightningFS keeps the promise of its last save, and each later call
  waits for it. One refusal failed every later edit of the page.

A delete had the same gap: the content went first, and the index still named the file.

## Decision

**`DurableBackend` extends the backend of LightningFS and keeps one rule: the index on disk never
names a file whose content is not there.**

- A new file whose content did not arrive leaves the index.
- The index goes to disk before a write over a file, if it has a new file that the disk does not.
- A deleted file leaves the index first, and its content goes after the next save. A new file does
  not take its inode before that.
- A save that failed is tried again each two seconds. Until it works, the tab keeps the files and
  their lock, so another tab waits and cannot build on the old index.
- A loose object of git counts as there only if its SHA-1 fits its name. Git then writes a lost
  object again.

**A backup of a history with a hole in it fails.** `buildBundle` left out what it did not find.

## Alternatives

- **A new instance of the file system after each failure.** It loses what is in memory and not on
  disk. Before the failure, an object with no content can still go to disk.
- **No more than a reset of the kept promise.** Each later edit works again, and a commit can then name an
  object with no content. That is worse than the error, because it looks saved.
- **A patch of the package.** The class uses the option `backend`, so an update of LightningFS needs
  no patch to be made again. It does use names that the package calls private.
- **Another file system, such as OPFS.** It moves every design of every user, for a fault that the
  class ends.

## Consequences

- All 24 cases end right in Chromium, Firefox and WebKit. An edit and its commit is 12 writes, where
  it was 10. The median commit took 3 ms more, in a repository of 5 files and in one of 150. An
  edit, a delete, opening a design and a clone of 300 files did not change.
- `tests/workspace/failed-write.test.ts` holds the cases, with a delete and with two tabs.
- An update of LightningFS can move what the class builds on. The test then fails.
- The class does not repair a commit that lost its content before. The design opens from its working
  file, and a message offers to export it.
