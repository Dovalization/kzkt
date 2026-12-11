# Phase 72 — one dialog for a design's name and home

**Status:** scoped and agreed on 2026-12-10. It starts after the deploy of Phase 71, and its first task is to size it again. ADR-046 holds the decision.

**Goal:** one dialog over the running board holds the name of a design and the place where it
is kept. It replaces the inline rename, the publish dialog and the old new-design dialog. A
visitor who signs in keeps the work.

## What the product owner decided

| Subject                              | Decision                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------- |
| When the dialog opens by itself      | Once, on the first open of a new design. Escape or "Keep" changes nothing       |
| When the dialog opens on request     | From the name of the design in the header                                       |
| A rename before the design is pushed | The title, the file name and the address change together                        |
| A rename after the design is pushed  | The dialog offers to rename the file too, and says that its address changes     |
| The address after a rename           | It changes with no reload, through the History API of the browser               |
| A move to a repository               | Write, commit and push. The copy in the browser goes only after the push worked |
| A visitor in the dialog              | "This tab only: sign in to keep it" in place of the list of repositories        |
| A visitor who signs in               | The design and the attempt move into the workspace under the same name          |

The dialog is never a step before the board runs. The board solves under it.

## The encryption of "My local designs" (step 4b)

ADR-047 decides that AES-GCM encrypts the files of an account's store, with a key that only a
signed-in session gets. On 2026-12-11 the product owner added three decisions:

| Subject                     | Decision                                                                                                                                                                                         |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A store from before ADR-047 | The page offers a copy first. One tar archive holds the folder of each repository, with `.git` and the edits that are not committed. The encryption starts only after the download.              |
| The seal                    | A record in the store says that each file is encrypted. It records `downloaded`, or `nothing-to-copy` for a store with no plain files. After the seal, a file that is not encrypted is an error. |
| A sign-out                  | A `BroadcastChannel` tells each tab of the browser. A tab that holds the key forgets it and loads the start page again.                                                                          |

The deploy needs `WORKSPACE_KEY_SECRET` in each environment, before the first deploy of this
step.

## Steps

1. A file moves in the working tree, and the pointers to it follow.
2. The binding can wait for its last write.
3. The place where a design is kept becomes state, so that a rename or a move can change it.
4. The rename.
5. The move to a repository.
6. The dialog, and the three controls that it replaces go.
7. The sign-in round trip.

## Done when

The deployed app renames a design with no reload. It moves a design to a repository, and a
push that fails loses nothing. A visitor's work stays across a sign-in.
