---
name: incident-reenactment
kind: execution
description: Prove a suspected failure is real by running the target's own load test at the base commit, then prove a change fixes it by running the same harness (same seeds) at the fix commit.
---

# Incident Reenactment

Runs the repository's load-test harness for real, in throwaway git worktrees, at two commits with
identical options and seeds. Reports two separate quantities and never blends them:

1. the recon prior: how many independent cold reads found the top hypothesis (an agreement count);
2. the measured execution delta, with every statistical bound stated at its confidence level.

A claim that the change is safe is only reported when the sufficiency checks pass.
