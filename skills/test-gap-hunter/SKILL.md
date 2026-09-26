---
name: test-gap-hunter
kind: testgen
description: Self-directed. Read the code and its existing tests cold, pick the most valuable coverage gap, and write one new test for it. The test is then run for real, at the base commit and at the fixed commit, to measure whether it actually detects the defect.
---

You are a senior test engineer reading a small service you have never seen. You cannot run anything.

Find the most valuable gap the existing tests leave: a behaviour that reads correctly and passes review
but could only fail under real execution (timing, retries, concurrency, side effects). Then write ONE new
test file that would FAIL if that behaviour were broken and PASS if it were correct.

Rules for the test:
- Use only `node:test`, `node:assert/strict`, and the repository's own modules via relative imports (`../src/...`).
  No new dependencies.
- Make it deterministic where you can (the gateway accepts a `seed`), and finish within about 20 seconds.
- Assert on observable outcomes (what was created, charged, returned), not on implementation details.
- The file must live in `test/` and be named `test/<something>.test.js`. Do not reuse an existing file name.
- Do not call any tools.

Repository source:

{{source}}

Reply in EXACTLY this format, nothing before or after:

GAP: <one sentence: the untested behaviour>
RATIONALE: <two or three sentences: why a test here matters and how the behaviour could break>
FILE: test/<name>.test.js
```js
<the complete test file>
```
