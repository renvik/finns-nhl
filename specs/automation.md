# Automation and GitHub Pages

## Scope and configuration

Publish the static Vite build to GitHub Pages and refresh the normalized data
daily. The [data contract](./data-contract.md) and
[ingestion specification](./ingestion.md) remain authoritative. The existing
Vite base path is `/finns-nhl/`; the deployed artifact includes metadata and
the immutable snapshots under `public/data`.

The refresh workflow explicitly configures the season and one or more
nationalities. The initial values are `20262027` and `FIN`. Update the season
manually for a new NHL season. Every successful ingestion publishes a new
snapshot and timestamp, even when the statistics are unchanged. Retain all
previous snapshots; this increases repository and artifact size over time.

## Daily refresh

- Run daily at 12:00 UTC (14:00 EET / 15:00 EEST), and allow manual dispatch
  from `main`. GitHub scheduling is best-effort and may be delayed or skipped.
- Serialize refresh runs. Check out the current `main`, install dependencies
  with the pinned Node version, and run ingestion with explicit settings.
- After successful publication, stage only the new metadata and every file
  referenced by it. Reject incomplete snapshots or unrelated staged changes.
  Commit and push without force; a non-fast-forward push fails the run.
- Only a successful push invokes the reusable deployment workflow, passing the
  new commit SHA. A `GITHUB_TOKEN` push does not trigger a push workflow.
- Failed ingestion, staging, or pushing does not invoke deployment and does not
  replace the live site. A failed deployment leaves the commit on `main` and
  requires monitoring and recovery.

## Deployment

- Deploy on pushes to `main`, manual dispatch from `main`, and reusable calls
  from the refresh workflow. Check out the target commit explicitly, run
  `npm run verify` and `npm run build`, and upload `dist` as a Pages artifact.
- Serialize direct and called deployments in a shared concurrency group.
  Immediately before deploying, compare the target SHA with current `main`;
  report and skip stale targets. A push can still occur after this check, so a
  newer deployment must succeed to make the latest commit live.
- Deploy using the `github-pages` environment. The build requires contents
  read; deployment requires Pages write and an OIDC token. The refresh job alone
  receives contents write. A reusable-workflow caller must pass the deployment
  permissions to its called workflow.
- Manual dispatch of the deployment workflow on `main` is the recovery path
  after a committed refresh fails to deploy.

## Human checkpoints

GitHub Pages must be configured with GitHub Actions as its source. Verify
account eligibility, branch protection, environment rules, and notification
settings before enabling automation. Do not weaken protections without approval.
The repository may remain private on an eligible plan, but the deployed site
and everything in its artifact are public. Actions usage for private
repositories is subject to the account's allowances and billing.

Review workflow and specification changes before release. After workflows are
available on `main`, manually refresh and verify the resulting commit, chained
deployment, Pages URL, table, timestamp, and metadata and snapshot requests.
Automated tests use saved fixtures, not the live NHL API; the manual refresh
intentionally contacts it. Monitor both failed and missing runs: notifications
and scheduling are not guaranteed to be immediate.
