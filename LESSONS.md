# Development evidence

Follow [Development feedback](AGENTS.md#development-feedback). Keep entries specific to this project. A candidate is evidence for review and has no authority to change the product.

For each substantive observation, give it a stable ID and record the date, affected requirement and revision, expected and actual behavior, a safe evidence reference, alternatives and counterexamples. Begin with candidate status and project scope. Record a repeatable check, revisit trigger and outcome. Link any later adoption, replacement or retirement decision and its verification. Leave unknowns explicit.

## L1 · 2026-12-31 · DEV3, DEV10 · candidate · project

On the working changes over `c766565`, entering `HTTPServer ID` should have shown `Http Server Id` in Title Case. The function returned that value but Chrome for Testing 1255 showed an empty box. The heading and textarea both had `id="case-title"`, so the first element received the value. The snake_case output worked. A simulated control keyed by selector alone can hide this collision. Check all static IDs for uniqueness in [the page tests](tests/tools.test.mjs) and compare the visible Title Case value and Copy result in Chrome. Revisit when adding another tool or output. The static check cannot establish uniqueness for elements created at runtime.

The existing control lookup check and the new static ID check both failed on the duplicate. Giving case results their own `case-output-` prefix fixed both. On 2026-12-31 the local file and unpacked extension displayed `Http Server Id` and passed it to a clipboard stub. The real system clipboard was outside this trial.
