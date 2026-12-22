# dev-4d-pocket project instructions

## Before every change

1. Read [the regression guide](DEVELOPMENT.md), the affected specification and decisions, and the relevant code and tests. Check the starting revision and local edits. Trace shared callers and data consumers. Establish what works now and reproduce reported failures safely. If evidence disagrees, inspect history and record what remains uncertain.
2. **Before editing, show a short plan** for every implementation, including small fixes and refactors. Name the affected IDs, current and requested behavior, adjacent behavior and data to preserve, proposed edits, risk and checks. A few lines suffice. Revisit the plan if scope expands.
3. Proceed on clear, authorized work. Ask only about unresolved behavior or high-risk changes such as data loss, migrations, permission expansion, compatibility breaks or major architecture changes. Obtain approval for the specific risk before proceeding unless already granted.
4. Add a regression test for each fix where repeatable. Otherwise document the exact manual check. Review the full diff against the plan, including shared consumers and unrelated edits. Never weaken a test to make it pass. Change an expectation only for an intentional requirement change.
5. Check the new outcome, the preserved paths and relevant failures on the actual product. Run the required broader checks. Update requirements, tests, decisions and user guidance together. Report changes, preserved behavior, evidence, failures and gaps separately. A build alone cannot verify behavior.
