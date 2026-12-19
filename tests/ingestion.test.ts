// @vitest-environment node

import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  fetchSkaterBios,
  fetchSkaterSummaries,
  parseBioRow,
  parseSummaryRow,
} from '../scripts/api-client.ts'
import { runIngestion } from '../scripts/ingest.ts'
import { normalizeSkaters } from '../scripts/normalize.ts'
import { publishSnapshot } from '../scripts/publish.ts'
import type {
  PublishedMetadata,
  RawSkaterBio,
  RawSkaterSummary,
} from '../scripts/types.ts'

const SEASON_ID = '20262027'

async function readJsonFixture(name: string): Promise<unknown> {
  const path = fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))
  return JSON.parse(await readFile(path, 'utf8')) as unknown
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readRawSamples(): Promise<{
  summaries: RawSkaterSummary[]
  bios: RawSkaterBio[]
}> {
  const summaryFixture = await readJsonFixture('skater-summary-sample.json')
  const bioFixture = await readJsonFixture('skater-bios-sample.json')
  if (!Array.isArray(summaryFixture) || !Array.isArray(bioFixture)) {
    throw new Error('Raw sample fixtures must be arrays')
  }

  return {
    summaries: summaryFixture.map((row) => parseSummaryRow(row, SEASON_ID)),
    bios: bioFixture.map((row) => parseBioRow(row)),
  }
}

async function readEdgeCaseSamples(): Promise<{
  summaries: RawSkaterSummary[]
  bios: RawSkaterBio[]
}> {
  const fixture = await readJsonFixture('normalization-edge-cases.json')
  if (!isRecord(fixture) || !Array.isArray(fixture.summaries) || !Array.isArray(fixture.bios)) {
    throw new Error('Normalization edge-case fixture has an invalid shape')
  }

  return {
    summaries: fixture.summaries.map((row) => parseSummaryRow(row, SEASON_ID)),
    bios: fixture.bios.map((row) => parseBioRow(row)),
  }
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status })
}

async function withTemporaryDirectory<T>(
  run: (directory: string) => Promise<T>,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'finns-nhl-ingest-'))
  try {
    return await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

describe('NHL Stats API client', () => {
  it('uses canonical season filters and stable sorting for both endpoints and follows all pages', async () => {
    const samples = await readRawSamples()
    for (const [endpoint, fetchRows, fixture] of [
      ['summary', fetchSkaterSummaries, samples.summaries],
      ['bios', fetchSkaterBios, samples.bios],
    ] as const) {
      const urls: URL[] = []
      const fetchImpl: typeof fetch = async (input) => {
        const url = new URL(String(input))
        urls.push(url)
        const start = Number(url.searchParams.get('start'))
        const data = start === 0 ? fixture.slice(0, 2) : fixture.slice(2)
        return jsonResponse({ data, total: fixture.length })
      }

      const rows = await fetchRows(SEASON_ID, { fetchImpl })
      expect(rows).toHaveLength(3)
      expect(urls.map((url) => url.searchParams.get('start'))).toEqual(['0', '2'])
      for (const url of urls) {
        expect(url.pathname.endsWith(`/${endpoint}`)).toBe(true)
        expect(url.searchParams.get('limit')).toBe('100')
        expect(url.searchParams.get('isAggregate')).toBe('false')
        expect(url.searchParams.get('isGame')).toBe('false')
        expect(url.searchParams.get('sort')).toBe(
          '[{"property":"playerId","direction":"ASC"}]',
        )
        expect(url.searchParams.get('cayenneExp')).toBe(
          'gameTypeId=2 and seasonId<=20262027 and seasonId>=20262027',
        )
      }
    }
  })

  it('retries transient HTTP errors and does not retry permanent errors', async () => {
    const waits: number[] = []
    let attempts = 0
    const transientFetch: typeof fetch = async () => {
      attempts += 1
      return attempts === 1
        ? new Response('', { status: 503 })
        : jsonResponse({ data: [], total: 0 })
    }

    await expect(fetchSkaterSummaries(SEASON_ID, {
      fetchImpl: transientFetch,
      wait: async (milliseconds) => {
        waits.push(milliseconds)
      },
    })).resolves.toEqual([])
    expect(attempts).toBe(2)
    expect(waits).toEqual([250])

    attempts = 0
    const permanentFetch: typeof fetch = async () => {
      attempts += 1
      return new Response('', { status: 400 })
    }
    await expect(fetchSkaterSummaries(SEASON_ID, {
      fetchImpl: permanentFetch,
      wait: async () => {},
    })).rejects.toThrow('HTTP 400')
    expect(attempts).toBe(1)
  })

  it('rejects malformed or incomplete responses', async () => {
    const invalidFixture = await readJsonFixture('invalid-api-page.json')
    await expect(fetchSkaterSummaries(SEASON_ID, {
      fetchImpl: async () => jsonResponse(invalidFixture),
    })).rejects.toThrow('data array')

    const { summaries } = await readRawSamples()
    let request = 0
    await expect(fetchSkaterSummaries(SEASON_ID, {
      fetchImpl: async () => {
        request += 1
        return request === 1
          ? jsonResponse({ data: [summaries[0]], total: 2 })
          : jsonResponse({ data: [], total: 2 })
      },
    })).rejects.toThrow('incomplete result set')
  })
})

describe('skater normalization', () => {
  it('uses current team for traded players and ranks equal points 1, 1, 3', async () => {
    const { summaries, bios } = await readRawSamples()
    const normalized = normalizeSkaters(summaries, bios, 'FIN')
    const tradedPlayer = normalized.find((row) => row.playerId === 8482691)

    expect(tradedPlayer?.team).toBe('TOR')
    expect(normalized.map((row) => row.rank)).toEqual([1, 2, 3])

    const edgeCases = await readEdgeCaseSamples()
    const ranked = normalizeSkaters(
      edgeCases.summaries,
      edgeCases.bios,
      'FIN',
    )
    expect(ranked.map((row) => [row.playerId, row.rank])).toEqual([
      [1001, 1],
      [1002, 1],
      [1003, 3],
    ])
    expect(ranked.every((row) => row.nationalityCode === 'FIN')).toBe(true)
  })

  it('rejects empty or inconsistent inputs', async () => {
    const { summaries, bios } = await readRawSamples()
    const invalidSummaries = summaries.map((summary) => ({ ...summary }))
    invalidSummaries[0].points = 0

    expect(() => normalizeSkaters([], [], 'FIN')).toThrow('No skater rows')
    expect(() => normalizeSkaters(
      invalidSummaries,
      bios,
      'FIN',
    )).toThrow('points do not equal')
    expect(() => normalizeSkaters(
      summaries,
      bios.slice(1),
      'FIN',
    )).toThrow('result counts do not match')
  })
})

describe('snapshot publication', () => {
  it('fetches the season once and publishes only matching players for each nationality', async () => {
    await withTemporaryDirectory(async (directory) => {
      const { summaries, bios } = await readEdgeCaseSamples()
      const endpoints: string[] = []
      const metadata = await runIngestion({
        seasonId: SEASON_ID,
        nationalityCodes: ['FIN', 'CAN'],
        outputDirectory: directory,
        apiOptions: {
          fetchImpl: async (input) => {
            const endpoint = new URL(String(input)).pathname.split('/').pop()
            if (endpoint !== 'bios' && endpoint !== 'summary') {
              throw new Error(`Unexpected endpoint: ${endpoint}`)
            }
            endpoints.push(endpoint)
            const data = endpoint === 'bios' ? bios : summaries
            return jsonResponse({ data, total: data.length })
          },
        },
      })

      expect(endpoints.sort()).toEqual(['bios', 'summary'])
      expect(metadata.availableNationalities).toEqual(['CAN', 'FIN'])
      for (const [nationality, ids] of [
        ['FIN', [1001, 1002, 1003]],
        ['CAN', [1004]],
      ] as const) {
        const rows = JSON.parse(await readFile(
          join(directory, 'snapshots', metadata.snapshotId, `${nationality}-skaters.json`),
          'utf8',
        )) as { playerId: number; nationalityCode: string }[]
        expect(rows.map((row) => row.playerId)).toEqual(ids)
        expect(rows.every((row) => row.nationalityCode === nationality)).toBe(true)
      }
    })
  })

  it('runs the complete pipeline using saved fixtures and a mocked API', async () => {
    await withTemporaryDirectory(async (directory) => {
      const { summaries, bios } = await readRawSamples()
      const metadata = await runIngestion({
        seasonId: SEASON_ID,
        nationalityCodes: ['FIN'],
        outputDirectory: directory,
        apiOptions: {
          fetchImpl: async (input) => {
            const endpoint = new URL(String(input)).pathname.endsWith('/bios')
              ? bios
              : summaries
            return jsonResponse({ data: endpoint, total: endpoint.length })
          },
          wait: async () => {},
        },
        now: () => new Date('2026-12-07T06:00:00.000Z'),
      })

      expect(metadata.availableNationalities).toEqual(['FIN'])
      const publishedRows = JSON.parse(await readFile(
        join(
          directory,
          'snapshots',
          metadata.snapshotId,
          'FIN-skaters.json',
        ),
        'utf8',
      )) as unknown
      expect(publishedRows).toHaveLength(3)
      expect(JSON.parse(await readFile(
        join(directory, 'metadata.json'),
        'utf8',
      ))).toEqual(metadata)
    })
  })

  it('switches metadata only after a complete versioned snapshot is written', async () => {
    await withTemporaryDirectory(async (directory) => {
      const oldMetadata: PublishedMetadata = {
        lastUpdated: '2026-12-06T00:00:00.000Z',
        season: SEASON_ID,
        snapshotId: 'old-snapshot',
        availableNationalities: ['FIN'],
      }
      const oldSnapshot = join(directory, 'snapshots', 'old-snapshot')
      await mkdir(oldSnapshot, { recursive: true })
      await writeFile(
        join(oldSnapshot, 'FIN-skaters.json'),
        '[{"playerId":1}]\n',
      )
      const metadataPath = join(directory, 'metadata.json')
      const oldMetadataText = `${JSON.stringify(oldMetadata, null, 2)}\n`
      await writeFile(metadataPath, oldMetadataText)

      const { summaries, bios } = await readRawSamples()
      const rows = normalizeSkaters(summaries, bios, 'FIN')
      await expect(publishSnapshot({
        outputDirectory: directory,
        seasonId: SEASON_ID,
        skatersByNationality: new Map([['FIN', []]]),
      })).rejects.toThrow('No skater rows')
      expect(await readFile(metadataPath, 'utf8')).toBe(oldMetadataText)

      const metadata = await publishSnapshot({
        outputDirectory: directory,
        seasonId: SEASON_ID,
        skatersByNationality: new Map([['FIN', rows]]),
        now: () => new Date('2026-12-07T06:00:00.000Z'),
      })
      expect(metadata.snapshotId).not.toBe('old-snapshot')
      expect(JSON.parse(await readFile(metadataPath, 'utf8'))).toEqual(metadata)
      expect(JSON.parse(await readFile(
        join(
          directory,
          'snapshots',
          metadata.snapshotId,
          'FIN-skaters.json',
        ),
        'utf8',
      ))).toEqual(rows)
      expect(await readFile(
        join(oldSnapshot, 'FIN-skaters.json'),
        'utf8',
      )).toBe('[{"playerId":1}]\n')
    })
  })

  it('leaves the previous pointer unchanged when fetching fails', async () => {
    await withTemporaryDirectory(async (directory) => {
      const metadataPath = join(directory, 'metadata.json')
      const oldMetadata = {
        lastUpdated: '2026-12-06T00:00:00.000Z',
        season: SEASON_ID,
        snapshotId: 'existing',
        availableNationalities: ['FIN'],
      }
      const oldMetadataText = JSON.stringify(oldMetadata)
      await writeFile(metadataPath, oldMetadataText)

      await expect(runIngestion({
        seasonId: SEASON_ID,
        nationalityCodes: ['FIN'],
        outputDirectory: directory,
        apiOptions: {
          fetchImpl: async () => new Response('', { status: 400 }),
          wait: async () => {},
        },
      })).rejects.toThrow('HTTP 400')

      expect(await readFile(metadataPath, 'utf8')).toBe(oldMetadataText)

      const { summaries, bios } = await readEdgeCaseSamples()
      await expect(runIngestion({
        seasonId: SEASON_ID,
        nationalityCodes: ['FIN'],
        outputDirectory: directory,
        apiOptions: {
          fetchImpl: async (input) => {
            const data = new URL(String(input)).pathname.endsWith('/bios')
              ? bios.filter((bio) => bio.nationalityCode === 'FIN')
              : summaries
            return jsonResponse({ data, total: data.length })
          },
        },
      })).rejects.toThrow('result counts do not match')
      expect(await readFile(metadataPath, 'utf8')).toBe(oldMetadataText)
    })
  })
})
