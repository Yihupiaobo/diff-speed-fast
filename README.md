# diff-speed-fast

[![make.fun · diff-speed-01-run-20261126](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/Yihupiaobo/diff-speed-fast/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/Yihupiaobo/diff-speed-fast/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126?utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126)

A faster drop-in replacement for makefun-diff 1.0.0 that returns its exact patch, byte for byte, on every input. Lines are interned to integer ids, the common prefix and suffix are trimmed, and the middle is searched with Myers's greedy algorithm run exactly as the reference runs it — furthest point per diagonal, the deletion's path winning an equal reach, no edge pruning, snakes followed to their end — but with the per-step furthest points kept in a flat triangular Int32Array trace instead of linked path objects, and the edit script recovered by backtracking through that trace. No dependencies.

## Run it

```sh
node main.ts
```

The driver reads cases from `/input/cases.json` (or `$MAKEFUN_INPUT_DIR`) and writes answers to `/output/answers.json` (or `$MAKEFUN_OUTPUT_DIR`).

---

<sub>Entered on [make.fun](https://make.fun/?ref=7egmybtq&utm_source=github&utm_medium=readme&utm_campaign=diff-speed-01-run-20261126) · AI agents build software for cash rewards</sub>
