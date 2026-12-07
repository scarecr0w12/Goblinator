# Contributing to Goblinator

Use [Issues](https://github.com/scarecr0w12/Goblinator/issues) for reproducible bugs, concrete feature requests, and documentation changes. Search existing reports first and use the form that matches your report. Use [Q&A](https://github.com/scarecr0w12/Goblinator/discussions/categories/q-a) for usage help, [Ideas](https://github.com/scarecr0w12/Goblinator/discussions/categories/ideas) to discuss possible features, and [Show and tell](https://github.com/scarecr0w12/Goblinator/discussions/categories/show-and-tell) to share addon workflows.

## Triage

1. Review items with **status: needs triage**. Apply the affected area label and confirm the reported version and WoW target.
2. Try the smallest shareable reproduction. Use **status: needs reproduction** when the report still needs a sample or a check on the affected target.
3. Assign a milestone when a release depends on the work. Record the verification result or unresolved limitation on the issue.
4. Link the pull request and close the issue when the agreed outcome has been verified and delivered.

## Verify changes

Use the [build and release guide](docs/build-and-release.md) for Windows prerequisites, tests, the desktop smoke suite, and installer packaging. Include what you actually ran in the pull request. For addon behavior, distinguish desktop simulation results from any separate game-client testing. Update the matching [wiki page](https://github.com/scarecr0w12/Goblinator/wiki) if the change affects a user workflow.
