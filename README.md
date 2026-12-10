# Finnish NHL Players - Skater Statistics

A static React application showing normalized NHL skater statistics from
versioned JSON snapshots. The browser does not call the NHL API.

## Local development

Use the Node.js version in `.node-version`, then run:

```text
npm ci
npm run dev
npm run verify
npm run build
```

`npm run ingest` fetches live NHL data and publishes a local snapshot. Its
options and failure behavior are documented in
[the ingestion specification](./specs/ingestion.md). Tests use saved fixtures
and do not call the NHL API.

## GitHub Pages release

The repository may remain private with an eligible GitHub plan, but the Pages
site and all files in the deployed artifact are public. Review the artifact
before release. For this repository, the expected site URL is
`https://renvik.github.io/finns-nhl/`.

After reviewing and merging the workflows into `main`:

1. In repository **Settings > Pages**, choose **GitHub Actions** as the source.
   Confirm the account permits Pages for a private repository.
2. Confirm Actions can push to `main`, and that any branch protection and
   `github-pages` environment rules allow the intended automation. Do not
   bypass or weaken protection without review.
3. Configure and verify GitHub Actions failure notifications. Monitor missing
   scheduled runs as well; GitHub scheduling and notifications are best-effort.
4. Manually run **Daily NHL statistics refresh** on `main`. Check that the
   commit contains metadata and its referenced snapshot, that the chained
   deployment built the pushed SHA, and that the Pages site displays the table
   and UTC timestamp with no failed asset or data requests.

The refresh is scheduled at 06:45 UTC, or 08:45 EET / 09:45 EEST. In
[daily-stats.yml](./.github/workflows/daily-stats.yml), update `SEASON_ID`
manually for each new season and configure `NATIONALITIES` as space-separated
ISO alpha-3 codes. A successful refresh creates a new snapshot and timestamp
even when the statistics are unchanged. Old snapshots remain in the repository
and build, so storage and artifact size grow over time.

If ingestion or the push fails, inspect the failed run and retry the refresh
after resolving the error; the previously deployed site remains live. A push
can fail if `main` advances during ingestion: retry rather than force-pushing.
If the commit succeeded but deployment failed, manually run **Deploy GitHub
Pages** on `main`. A stale deployment is skipped; ensure the latest `main`
deployment succeeds. Private-repository Actions usage is subject to account
allowances and billing.

See the [automation specification](./specs/automation.md) for the full release
and failure contract.
