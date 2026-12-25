# Phase 72 — one dialog for a design's name and home

**Status:** built. 72a was deployed on 2026-12-12 at `e146493c`: Vercel deployed it on the push. ADR-046 holds the decision.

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

_Changed by the product owner on 2026-12-25, for a new design only: "New design" opens its own
window over the start page, and nothing exists before "Create". This dialog stays for a design
that exists. An example opens at once, so only an empty board stood behind the dialog. "Cancel"
then left a design with a drawn name, and the first commit showed a file that nobody made._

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

## 72a, the part in this browser

ADR-047 split the phase on 2026-12-11. 72a holds the designs in this browser. 72b holds the
designs with a remote. Some rows of the first table above are for the tab store of ADR-046,
which ADR-047 removed. A visitor's design is now kept in "Shared in this browser", and a
sign-in does not move it.

72a built these steps:

1. A file moves in the working tree, and the pointers to it follow.
2. The binding can wait for its last write.
3. The place where a design is kept is state, so a rename or a move can change it.
4. The two stores in this browser, and the encryption of "My local designs" (4b).
5. A rename in this browser. The title, the file and the address change together, with no
   reload. The dialog refuses a name that another design in the same store has.
6. A copy or a move from "Shared in this browser" to "My local designs", with the history of the
   design.
7. The dialog. It replaces the inline rename in the header.
8. The tab store of Phases 70 and 71 goes.

The product owner decided the dialog on 2026-12-11:

| Subject                          | Decision                                                                                                                                                             |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The title of the dialog          | "Title and location", and its field is "Title". The sitting said "Name and location", and the product owner corrected it the same day: it is the title of the design |
| A change of store                | "Move" is the primary button, and "Save a copy" is the second button                                                                                                 |
| The board after a copy           | It stays on the original. The message has an action, "Open the copy"                                                                                                 |
| A move out of "My local designs" | Not in 72a                                                                                                                                                           |
| A visitor in the dialog          | One line says where the design is kept, and has a link to sign in                                                                                                    |
| A rename                         | It is not a commit. It stays a change in the working tree, the same as an edit                                                                                       |

72b keeps the move to a repository and the rename of a design with a remote. It also removes the
publish dialog and the old new-design dialog on `/designs`. Today, that dialog is the only
way to start a design in a repository.

**72a is done when** the deployed app does these things:

- It renames a design in each store with no reload.
- It moves a shared design to "My local designs" with no reload, and a copy stays readable.
- It encrypts the files of "My local designs" at rest, and a sign-out in one tab closes them in
  each tab.

The deploy needs `WORKSPACE_KEY_SECRET` in each Vercel environment first. The product owner
sets it.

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
