# Decisions

Why the code is the way it is, one entry per decision, newest last. The history behind
a line of code lives here and in the commit message, not in a comment next to it.

## 1. The comment rule (12. 12. 2026)

A comment says why the code is this way now, in 3 lines or fewer. Owner quotes, rounds,
audit IDs and "it used to…" go in the commit message and DECISIONS.md.

Why: in `Lab.tsx` comments outnumbered code (2,501 vs 2,404 lines), and most of them were
the story of earlier rounds. A reader needs the current reason; the story is in git.
