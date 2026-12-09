# NHL Skater Ingestion

## Purpose and scope

This specification defines how the ingestion script retrieves regular-season
skater statistics, joins player nationality and current-team data, and
publishes normalized snapshots. The API-specific behavior here is based on
requests to the NHL Stats API made on 2026-12-07. The normalized output remains
defined by the [data contract](./data-contract.md).

## API requests

The client uses these endpoints:

- `https://api.nhle.com/stats/rest/en/skater/summary`
- `https://api.nhle.com/stats/rest/en/skater/bios`

Both requests use `isAggregate=false`, `isGame=false`, `start`, `limit`, and
`cayenneExp`. The Cayenne expression is:

```text
seasonId={seasonId} and gameTypeId=2 and nationalityCode='{nationalityCode}'
```

`seasonId` is the eight-digit NHL season identifier; `gameTypeId=2` selects the
regular season. Nationality codes are validated as uppercase ISO 3166-1
alpha-3 before interpolation. The string-valued nationality filter requires
single quotes. The filter was verified against both endpoints; the summary
response itself does not include a `nationalityCode` field, so the bio response
is authoritative for local nationality filtering.

The API response has a `data` array and a non-negative integer `total`. With
`start=0` and no `limit`, the summary endpoint returned 50 rows, confirming the
default page size. A request for 1,000 rows returned at most 100, so clients
request 100 and continue from the number of rows actually received. Pagination
must stop only after exactly `total` rows have been collected. A changing
`total`, an empty page before reaching `total`, an oversized page, or otherwise
incomplete results fail the run.

### Fields used

The summary endpoint provides `playerId`, `seasonId`, `skaterFullName`,
`teamAbbrevs`, `gamesPlayed`, `goals`, `assists`, `points`, `penaltyMinutes`,
and `plusMinus`. `teamAbbrevs` may contain multiple comma-separated teams for
a traded player (observed: `VAN,TOR`); it must not be used as the displayed
team.

The bio endpoint provides `playerId`, `nationalityCode`, and
`currentTeamAbbrev`. Join the endpoints by `playerId`. Use
`currentTeamAbbrev` as the normalized `team`, so a player traded during the
season is shown with the current team only (observed for Aatu Raty:
`teamAbbrevs=VAN,TOR`, `currentTeamAbbrev=TOR`). Verify nationality against
`nationalityCode` locally even when the API filter is present. Every selected
bio must have a matching summary row.

Saved real-response examples are in `tests/fixtures/`. They are small samples,
not full result sets; pagination is tested with mocked multi-page responses.

Run the pipeline with `npm run ingest`. It defaults to season `20262027` and
nationality `FIN`; override them with `--season-id` and one or more repeated
`--nationality` options. For example:

```text
npm run ingest -- --season-id 20262027 --nationality FIN --nationality SWE
```

## Fetching and failure behavior

- Use a 20-second request timeout.
- Retry HTTP 408, 429, and 5xx responses at most twice after the initial
  request. Respect `Retry-After` up to a 10-second delay; otherwise use bounded
  exponential delays.
- Do not retry other HTTP errors, malformed JSON, invalid response shapes, or
  incomplete pagination. Network and timeout errors also fail immediately.
  Surface the error and do not publish.
- The client requests summary and bio pages independently for each requested
  nationality. It validates the exact result totals and joins locally.

## Normalization and ordering

- Use the summary fields for `gp`, `g`, `a`, `pts`, `pim`, `plusMinus`, and
  `name`; use the bio fields for `nationalityCode` and current `team`.
- Filter to the requested nationality using bio `nationalityCode`.
- Reject duplicate player IDs, missing matching bios, invalid required values,
  and `points` that do not equal `goals + assists`.
- Require summary and bio result sets to have matching counts and player IDs;
  a mismatch indicates an incomplete or inconsistent API response.
- Sort by points descending, then `playerId` ascending for deterministic
  ordering among ties.
- Calculate competition rank from points only. Equal point totals share a
  rank, so the rank sequence is `1, 1, 3`; the secondary sort does not affect
  rank.

## Validation and snapshot publication

Validate all normalized rows and metadata before changing the current
published pointer. Write each nationality file into a new unique directory at
`public/data/snapshots/{snapshotId}/`. Once the complete snapshot has been
written, atomically replace `public/data/metadata.json` with metadata
containing that `snapshotId`. This single-file pointer switch ensures readers
see either the old complete snapshot or the new complete snapshot, never a
mixed set. Never modify or remove the previous snapshot during publication.

Metadata contains `lastUpdated` as an ISO-8601 UTC timestamp, the requested
season, the generated `snapshotId`, and exactly the nationality codes present
in the new snapshot. A failed fetch, normalization, validation, write, or
metadata replacement must leave the previous metadata pointer unchanged.
