# Static Skater Data Contract

## Purpose and scope

This document defines the API-independent JSON contract shared by the NHL stats
ingestion process and the web client. The first release publishes Finnish
skater statistics for the 2026-27 regular season; the contract supports adding
other nationalities without changing the schema.

The NHL API's raw response shape, pagination, field mapping, and retry behavior
belong in the ingestion specification, not in this contract.

## Files

- `public/data/metadata.json` describes the published data.
- `public/data/snapshots/{snapshotId}/{nationalityCode}-skaters.json` contains
  one nationality's normalized skater rows for a single immutable snapshot.
- `nationalityCode` is an uppercase ISO 3166-1 alpha-3 country code.
- `snapshotId` is a unique path-safe identifier generated for each publication.

The metadata points to an immutable snapshot. The snapshot directory must be
fully written and validated before `metadata.json` is atomically replaced.
Readers use the `snapshotId` from the metadata to locate every nationality
file. Do not update metadata if validation or writing fails; retain the
last-known-good metadata and snapshot.

## Metadata

`metadata.json` is a JSON object with this shape:

```json
{
  "lastUpdated": "2026-10-10T06:45:00.000Z",
  "season": "20262027",
  "snapshotId": "20261010T064500000Z-unique-id",
  "availableNationalities": ["FIN"]
}
```

| Property | Type | Contract |
| --- | --- | --- |
| `lastUpdated` | string | UTC timestamp in ISO 8601 format, including the `Z` suffix. It identifies when this snapshot was generated. |
| `season` | string | NHL season identifier in `YYYYYYYY` form, such as `20262027`. |
| `snapshotId` | string | Unique path-safe identifier used in the data file path. |
| `availableNationalities` | string array | Non-empty, unique uppercase ISO 3166-1 alpha-3 codes. Each code has a matching skater data file. |

## Skater rows

Each nationality file is a non-empty JSON array. Rows contain the following
normalized properties:

| Property | Type | Display column | Contract |
| --- | --- | --- | --- |
| `playerId` | integer | — | Stable positive player identifier; unique within the file. |
| `nationalityCode` | string | — | Uppercase ISO 3166-1 alpha-3 code matching the file name and metadata. |
| `rank` | integer | RANKING | Positive competition rank within this nationality's rows. |
| `name` | string | NAME | Non-empty display name. |
| `team` | string | TEAM | Team code for the player at the latest successful data refresh. A traded player is shown with the latest team only, not a list of teams. |
| `gp` | integer | GP | Non-negative integer. |
| `g` | integer | G | Non-negative integer. |
| `a` | integer | A | Non-negative integer. |
| `pts` | integer | PTS | Non-negative integer equal to `g + a`. |
| `pim` | integer | PIM | Non-negative integer. |
| `plusMinus` | integer | +/- | Integer; may be negative, zero, or positive. |

Example:

```json
[
  {
    "playerId": 8470000,
    "nationalityCode": "FIN",
    "rank": 1,
    "name": "Example Player",
    "team": "CAR",
    "gp": 10,
    "g": 4,
    "a": 6,
    "pts": 10,
    "pim": 2,
    "plusMinus": 3
  }
]
```

The example values are illustrative only. Raw NHL API property names and
formats must not leak into this normalized contract.

## Ordering and ranking

- Rows are ordered by `pts` descending.
- Players with equal `pts` share a competition rank: for example, ranks are
  `1, 1, 3`, not `1, 1, 2`.
- The row order among equal-point players must be deterministic. The ingestion
  specification will define the secondary sort fields after real API fixtures
  have been inspected.
- Rank is calculated independently within each nationality file.

## Validation and publication

- Reject an empty data array, duplicate `playerId`, missing required property,
  invalid type, or a violation of the numeric and cross-field invariants above.
- Do not replace the last-known-good data files when validation fails.
- `metadata.json` must list exactly the nationality files available in the
  published snapshot.
- Snapshot data files are immutable after publication. Older snapshot
  directories may remain on disk; readers must follow only the current
  `snapshotId` in `metadata.json`.
- The client may rely on this contract and does not normalize or repair invalid
  rows.
