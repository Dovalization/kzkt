---
status: accepted
date: 2026-12-23
deciders:
  - Guilherme Doval
related:
  - ADR-051
tags:
  - errors
  - ui
  - security
---

# ADR-056: An error is one object, and one function reads what was thrown

## Context

Each window read the error that it caught by itself. Most of them showed `error.message` as it was.
So a person saw the words of a git library, such as "HTTP Error: 503", and no step to take. The
same failure had other words in the next window.

Three facts of the libraries made this worse:

- **The words of a refused push were lost.** `isomorphic-git` 1.41 does not wait for the body of a
  failed `POST`, so its error has a status and no text.
- **A status has no words.** HTTP/2 sends the number alone.
- **Our own server looked like the Git provider.** The git proxy refuses with a 404, and a Git
  provider answers 404 for a repository that is not there. A proxy that got no answer ended as a 500.

## Decision

**A failure is an `AppError`: a stable code, two sentences, at least one step, and what the other side
said.** `toAppError` makes it, and only that function reads the shape of an error that is not ours. The
catalogue in `src/shared/errors/catalogue.ts` holds the sentences and the steps of each code, and a
code without a step does not compile. A window, a message and a page show the same object.

## Consequences

- **The object is plain data.** A step is a name, such as `reconnect`, and the screen gives it a
  control. So a server can send the object. It never holds the error that was thrown, because that is
  for the console.
- **A status is shown only where the Git provider gave it.** The proxy marks each answer that it passes
  on. An answer without the mark is ours: a refusal has a code and no status, and a server that failed
  is not called GitHub.
- **An unknown error is not hidden.** It is `unexpected-error`, and its message is on the screen. It is
  the person's own screen and their own design.
- **One function cleans every text.** `toCleanText` takes out credentials, links, query strings and the
  markup of a page, and keeps 2,000 characters.
- **"Copy details" copies more than the message shows.** It has the whole cleaned text, and the message
  has one or two lines of it. A person reads the clipboard before they send it. A report that this app
  fills in for a public place will hold only words that this app wrote, and never this text.
- **A new kind of failure needs a code.** Until it has one, a person reads "Something unexpected went
  wrong", which is true and helps little.
- The places that still show `error.message` change one by one. A style rule comes after the last one.

## Alternatives considered

| Option                                              | Why it lost                                                                       |
| --------------------------------------------------- | --------------------------------------------------------------------------------- |
| Better words in each window                         | The same failure had different words, and each window had to know the git library |
| Only our own words, and the rest in the console     | A person could not say what failed, and could not send it to anybody              |
| An error class that holds its own words and buttons | A server cannot send a function, and a class loses its type on the way            |
| A box with the status, the response and the code    | The product owner refused it: it is heavy, and it says the same thing three times |
| The status text from the answer                     | HTTP/2 does not send one                                                          |

## Implementation notes

`src/shared/errors/` has the object, the catalogue and the cleaning.
`src/workspace/storage/answer-reading-http.ts` reads the body of a failed request and the mark of the
proxy. "New design" is the first window that shows the object, with `ui/failure-message.tsx`.
`tests/workspace/http-failures.test.ts` gives the real git client each status from a real server.

## References

- [SECURITY.md](../../SECURITY.md), for what the git proxy passes on.
- ADR-051, for the session that the proxy reads.
