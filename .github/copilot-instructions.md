# Project Instructions

## Project conventions

- Use TypeScript for application and data-pipeline code.
- Treat the Markdown specifications in `specs/` as the source of truth. Keep changes scoped to the specification relevant to the task.
- Keep nationality configurable; do not hardcode Finland-specific behavior into shared pipeline or UI logic.
- Keep raw NHL API shapes separate from normalized application data.
- Use saved fixtures for tests. Tests and verification must not depend on live NHL API requests.
- Preserve the last-known-good published data if ingestion validation fails.
- Treat changes to specifications, domain contracts, GitHub Actions workflows, and external API behavior as human-review checkpoints; clearly describe their impact.

## Verification

- Use the Node.js version pinned in `.node-version`.
- Use ESLint for linting application and TypeScript code.
- After code changes, run `npm run verify` and `npm run build`. Report failures explicitly rather than suppressing or bypassing them.
- Do not add dependencies unless the task requires them.
