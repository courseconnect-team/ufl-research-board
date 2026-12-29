---
name: review-loop
description: Review a PR and fix the findings for a set number of rounds.
argument-hint: "[pr-number] [max-rounds]"
disable-model-invocation: true
---

# Review loop

Arguments: $ARGUMENTS

The first is the PR number. The second is the maximum number of fix rounds, 3 if it's missing. If there's no PR number, ask for it.

## Setup

Stop and say why if the working tree isn't clean, the PR isn't open, or it comes from a fork. Otherwise run `git fetch origin` and `gh pr checkout <pr>`.

## Each round, up to the maximum

Say which round this is, such as "Round 2 of 3".

1. Start a new `pr-reviewer` agent, never an earlier one. In round 1 it reviews the whole PR. After that, give it the last reviewed SHA to diff from, all earlier findings, and the fixer's replies.
2. If a bug is part of a pattern, the reviewer must say so, so every case gets fixed. Pass the full list of cases to the fixer. In the next round, ask the reviewer to check that none are left, even outside the new diff.
3. If the reviewer reports `IMPORTANT: 0`, stop: the PR passed.
4. Send the Important findings to `pr-fixer`. Start it in round 1, then continue the same one with SendMessage, so it keeps its context.
5. Post one `gh pr comment` with the round number, the findings and what happened to each.
6. Stop early if the fixer is blocked, checks fail, or a finding it declined is raised again. A person needs to decide those.

If the last round pushed a fix, run one final review without fixing anything.

## Finish

Report whether the PR passed, the rounds used, and any open findings and nits. Never merge or approve the PR.
