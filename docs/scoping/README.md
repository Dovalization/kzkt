# Scoping notes — the git-native arc

Seven parallel investigations of the codebase, 2026-08-19, one per slice of the arc. Each
read the real code and proposed a phase decomposition with dependencies, sizes and
contradictions.

**These are working notes, not decisions.** `docs/GIT-NATIVE.md` is authoritative for the
arc and `docs/MILESTONE-NN.md` for a phase. What is here is the evidence behind the
sequence — including the findings that changed it, and the ones nobody has acted on yet.

Kept rather than discarded because the phases they describe are mostly unwritten: when
Phase 34 is scoped for real, the investigator's file and line citations are the fastest way
back to why it is shaped the way it is.

**`scope-browser-storage.md` is a later one and a different kind.** Dated 2026-08-26, after
Phase 33 shipped, it audits claims made about code that now exists rather than proposing a
decomposition of code that does not. It is here for the same reason as the rest — the
citations — plus one of its own: four of its seven claims were wrong, and the file records
why, so the same research is not commissioned twice.
