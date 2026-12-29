# Layout redesign acceptance

- Keep Puzzles 1–13, catalog settings and their proof records identical to the task baseline.
- Replace only 14–16; retain their IDs, survivor totals (12/12/16), rewards and saved best compatibility.
- Give every redesigned board a different wheel silhouette and directed route graph. Compare graph isomorphism while ignoring labels and orientation so rotations/mirrors cannot pass as new networks.
- Four or five wheels per board; at most three columns including return lanes. Level 14 has exactly one linked pair with the remaining doors independent.
- Audit orthogonal route geometry, contained arrows, unrelated corridor separation and mouth connections. Review actual rendered walls and arrows on every board.
- Verify real-simulator solutions at different input cadences/speeds, opposite handles and long planning pauses. Record delayed wrong continuations and required controls; separate settled-model bounds from human difficulty.
- Play every new board through actual touch input, capture initial view, a meaningful handoff and full result, and verify paired/independent behavior visually.
- Check 390×844, 375×667 and desktop fit. No clipping, overlapping HUD or unintended merged routes.
- Explore pause/resume and a delayed wrong continuation, then a clean restart. Verify old saved completions still load and replay does not pay duplicate rewards.
- Use a fixed QA build for touch runs to avoid the development reload that interrupted the previous task. Keep the user's existing server and save untouched; open the finished level on the existing server afterward.
- Run all sixteen puzzle proofs, targeted game regressions, typecheck and production build. Store evidence here and close owned QA processes.
