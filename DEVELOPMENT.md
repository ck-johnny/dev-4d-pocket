# dev-4d-pocket regression guide

## Scope and ownership

The [static website](docs/index.html) and [Chrome popup](manifest.json) share [one implementation](docs/app.js). Inputs and results stay local. Keep developer files outside the published docs directory.

## Regression checks

Use [the change workflow](AGENTS.md) before editing. Start with the affected IDs and trace adjacent consumers. These scenarios cover priority risks. Follow the linked requirements for the full behavior.

| ID | Behavior to preserve | Regression check | Evidence |
| --- | --- | --- | --- |
| DEV1 | Each selected character group contributes to the requested password length. Generation stays local. | Deselect all groups, check validation, then use a valid subset with similar characters excluded. Change a setting and verify the old result cannot be copied. | [Tool checks](tests/tools.test.mjs) |
| DEV2 | The counter splits commas and newlines, trims whitespace and keeps case by default. | Try A, a and blank lines. Toggle case folding and compare the total, unique count and JSON including a literal __proto__ key. | [Counter tests](tests/tools.test.mjs) |
| DEV3 | Both entry points expose the same tools. Copy failure leaves the result selectable. | Navigate from password to counter and back. Deny clipboard access, then verify the visible selection and keyboard copy instructions. | [Use both surfaces](README.md) |

## Verification

Source baseline at `cf8e34f`. Three Node tests passed with simulated form controls. The real popup and browser remain unverified. Record subsequent results by ID with revision, environment, commands, observed outcomes and remaining gaps. Recheck affected behavior after changes.

Run `node --test tests/tools.test.mjs`, open the local HTML file, and reload the unpacked extension. Repeat the privacy and clipboard checks on both surfaces with disposable inputs.

## Decisions

Keep the website and extension local and aligned. Record changes to validation and defaults in the shared guide. Keep IDs stable. Explain intentional changes, replacements and compatibility effects with the affected requirement.
