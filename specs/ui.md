# NHL Skater Statistics UI

## Purpose and scope

This specification defines the read-only local web UI for the normalized data
published by the [data contract](./data-contract.md). The UI presents the
current season's skaters and does not fetch from the NHL API, sort rows, or
normalize data in the browser.

## Data loading

Use `import.meta.env.BASE_URL` for every static-data request. Fetch
`data/metadata.json` first, then use its `snapshotId` to fetch
`data/snapshots/{snapshotId}/{nationalityCode}-skaters.json`. Do not construct
the nationality-file path without the metadata's snapshot ID; both resources
must come from the same immutable snapshot.

Reject unsuccessful HTTP responses, invalid JSON, invalid metadata, and
malformed or empty skater data. Show a loading state while requests are
pending. On failure, show a clear error and a Retry action; do not silently
substitute data or hide the error.

## Page content

- The page title is **Finnish NHL Players - Skater Statistics**.
- Read the season from metadata and render it as a season label, for example
  `20262027` as **2026–27 Regular Season**.
- Show `lastUpdated` as a human-readable date and time in UTC, including a UTC
  indication.
- Render the nationality selector only when metadata lists more than one
  nationality. Label it **Nationality** and use the available ISO alpha-3 codes
  as its options.
- Select `FIN` by default when it is available. If exactly one different
  nationality is available, show its data without a selector. If multiple
  nationalities are listed and `FIN` is absent, show an error instead of
  choosing a country implicitly.

## Skater table

Render the normalized JSON rows in their existing order in a semantic HTML
table. Do not add client-side sorting in this phase.

The table has exactly these nine columns, in order:

1. `RANKING` — `rank`
2. `NAME` — `name`
3. `TEAM` — `team`
4. `GP` — `gp`
5. `G` — `g`
6. `A` — `a`
7. `PTS` — `pts`
8. `PIM` — `pim`
9. `+/-` — `plusMinus`

Use a wider name column and equal-width statistics columns. Left-align headers
and values except points, which are centered. Keep their contents on a single
line. Highlight the points header and cells with a complementary color, and
expose the descending points order on the header.
Format positive plus/minus values with an explicit plus sign (for example
`+5`); render zero as `0` and negatives with their minus sign (for example `-2`).

## Responsive styling

Use a black page background and a white, bold system sans-serif page heading,
inspired by the NHL stats site's high-contrast visual language. Keep the
season and update information in its white card. Use a white table header
with readable dark text except for the highlighted points header; preserve the
other table body colors, subtle row striping, and borders. Do not depend on
external fonts or NHL assets.

Use CSS Modules for page and table styles. Maintain readable text and visible
keyboard focus in loading, error, and data states, and use horizontal scrolling
around the table on narrow screens. Keep only global reset and base-document
styles outside CSS Modules.

## Verification

Component tests use Vitest with jsdom and React Testing Library. They use saved
fixture data and mocked fetch responses, never live NHL API requests. Verify
the nine columns, data and loading/error states, season and UTC timestamp,
selector visibility and behavior, Retry behavior, and plus/minus formatting.
