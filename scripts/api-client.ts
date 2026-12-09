import type { RawSkaterBio, RawSkaterSummary } from './types.ts'

const API_BASE_URL = 'https://api.nhle.com/stats/rest/en/skater'
const PAGE_SIZE = 100
const REQUEST_TIMEOUT_MS = 20_000
const MAX_RETRIES = 2
const MAX_RETRY_AFTER_MS = 10_000

type SkaterEndpoint = 'summary' | 'bios'
type RowParser<T> = (value: unknown, seasonId: string) => T

export interface ApiClientOptions {
  fetchImpl?: typeof fetch
  wait?: (milliseconds: number) => Promise<void>
}

interface ApiPage<T> {
  data: T[]
  total: number
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function requiredInteger(
  record: Record<string, unknown>,
  property: string,
  context: string,
): number {
  const value = record[property]
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new Error(`${context}.${property} must be an integer`)
  }

  return value
}

function requiredString(
  record: Record<string, unknown>,
  property: string,
  context: string,
): string {
  const value = record[property]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${context}.${property} must be a non-empty string`)
  }

  return value
}

function nullableString(
  record: Record<string, unknown>,
  property: string,
  context: string,
): string | null {
  const value = record[property]
  if (value !== null && typeof value !== 'string') {
    throw new Error(`${context}.${property} must be a string or null`)
  }

  return value
}

export function validateSeasonId(seasonId: string): void {
  const match = /^(\d{4})(\d{4})$/.exec(seasonId)
  if (match === null || Number(match[2]) !== Number(match[1]) + 1) {
    throw new Error(`Invalid NHL season identifier: ${seasonId}`)
  }
}

export function validateNationalityCode(nationalityCode: string): void {
  if (!/^[A-Z]{3}$/.test(nationalityCode)) {
    throw new Error(`Invalid nationality code: ${nationalityCode}`)
  }
}

export function parseSummaryRow(
  value: unknown,
  seasonId: string,
): RawSkaterSummary {
  if (!isRecord(value)) {
    throw new Error('Summary row must be an object')
  }

  const context = 'summary row'
  const parsedSeason = requiredInteger(value, 'seasonId', context)
  if (parsedSeason !== Number(seasonId)) {
    throw new Error(`${context}.seasonId does not match ${seasonId}`)
  }

  const row: RawSkaterSummary = {
    playerId: requiredInteger(value, 'playerId', context),
    seasonId: parsedSeason,
    skaterFullName: requiredString(value, 'skaterFullName', context),
    gamesPlayed: requiredInteger(value, 'gamesPlayed', context),
    goals: requiredInteger(value, 'goals', context),
    assists: requiredInteger(value, 'assists', context),
    points: requiredInteger(value, 'points', context),
    penaltyMinutes: requiredInteger(value, 'penaltyMinutes', context),
    plusMinus: requiredInteger(value, 'plusMinus', context),
    teamAbbrevs: nullableString(value, 'teamAbbrevs', context),
  }

  if (row.playerId <= 0) {
    throw new Error(`${context}.playerId must be positive`)
  }

  return row
}

export function parseBioRow(value: unknown): RawSkaterBio {
  if (!isRecord(value)) {
    throw new Error('Bio row must be an object')
  }

  const context = 'bio row'
  const row: RawSkaterBio = {
    playerId: requiredInteger(value, 'playerId', context),
    nationalityCode: requiredString(value, 'nationalityCode', context),
    currentTeamAbbrev: nullableString(value, 'currentTeamAbbrev', context),
  }

  if (row.playerId <= 0) {
    throw new Error(`${context}.playerId must be positive`)
  }
  validateNationalityCode(row.nationalityCode)

  return row
}

function parsePage<T>(
  value: unknown,
  parseRow: RowParser<T>,
  seasonId: string,
): ApiPage<T> {
  if (!isRecord(value) || !Array.isArray(value.data)) {
    throw new Error('NHL API response must contain a data array')
  }

  const total = value.total
  if (typeof total !== 'number' || !Number.isInteger(total) || total < 0) {
    throw new Error('NHL API response total must be a non-negative integer')
  }

  return {
    data: value.data.map((row) => parseRow(row, seasonId)),
    total,
  }
}

function retryAfterMilliseconds(response: Response, retryIndex: number): number {
  const retryAfter = response.headers.get('retry-after')
  if (retryAfter !== null) {
    const seconds = Number(retryAfter)
    const retryAt = Number.isNaN(seconds)
      ? Date.parse(retryAfter)
      : Date.now() + seconds * 1000
    if (!Number.isNaN(retryAt)) {
      return Math.min(
        MAX_RETRY_AFTER_MS,
        Math.max(0, retryAt - Date.now()),
      )
    }
  }

  return Math.min(MAX_RETRY_AFTER_MS, 250 * 2 ** retryIndex)
}

function isRetryableStatus(status: number): boolean {
  return status === 408 || status === 429 || status >= 500
}

async function fetchPage<T>(
  endpoint: SkaterEndpoint,
  start: number,
  seasonId: string,
  nationalityCode: string,
  parseRow: RowParser<T>,
  options: ApiClientOptions,
): Promise<ApiPage<T>> {
  const query = new URLSearchParams({
    isAggregate: 'false',
    isGame: 'false',
    start: String(start),
    limit: String(PAGE_SIZE),
    cayenneExp: `seasonId=${seasonId} and gameTypeId=2 and nationalityCode='${nationalityCode}'`,
  })
  const url = `${API_BASE_URL}/${endpoint}?${query.toString()}`
  const fetchImpl = options.fetchImpl ?? fetch
  const wait = options.wait ?? ((milliseconds) => new Promise((resolve) => {
    setTimeout(resolve, milliseconds)
  }))

  for (let retryIndex = 0; ; retryIndex += 1) {
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })

    if (response.ok) {
      return parsePage(await response.json(), parseRow, seasonId)
    }

    if (!isRetryableStatus(response.status) || retryIndex >= MAX_RETRIES) {
      throw new Error(
        `NHL ${endpoint} request failed with HTTP ${response.status}`,
      )
    }

    await wait(retryAfterMilliseconds(response, retryIndex))
  }
}

async function fetchAllPages<T>(
  endpoint: SkaterEndpoint,
  seasonId: string,
  nationalityCode: string,
  parseRow: RowParser<T>,
  options: ApiClientOptions,
): Promise<T[]> {
  validateSeasonId(seasonId)
  validateNationalityCode(nationalityCode)

  const rows: T[] = []
  let total: number | undefined

  while (total === undefined || rows.length < total) {
    const page = await fetchPage(
      endpoint,
      rows.length,
      seasonId,
      nationalityCode,
      parseRow,
      options,
    )

    if (total === undefined) {
      total = page.total
    } else if (page.total !== total) {
      throw new Error(`NHL ${endpoint} total changed during pagination`)
    }

    if (page.data.length > PAGE_SIZE) {
      throw new Error(`NHL ${endpoint} returned more than ${PAGE_SIZE} rows`)
    }
    if (page.data.length === 0 && rows.length < total) {
      throw new Error(`NHL ${endpoint} returned an incomplete result set`)
    }
    if (rows.length + page.data.length > total) {
      throw new Error(`NHL ${endpoint} returned more rows than its total`)
    }

    rows.push(...page.data)
  }

  if (total === undefined || rows.length !== total) {
    throw new Error(`NHL ${endpoint} result set is incomplete`)
  }

  return rows
}

export function fetchSkaterSummaries(
  seasonId: string,
  nationalityCode: string,
  options: ApiClientOptions = {},
): Promise<RawSkaterSummary[]> {
  return fetchAllPages(
    'summary',
    seasonId,
    nationalityCode,
    parseSummaryRow,
    options,
  )
}

export function fetchSkaterBios(
  seasonId: string,
  nationalityCode: string,
  options: ApiClientOptions = {},
): Promise<RawSkaterBio[]> {
  return fetchAllPages(
    'bios',
    seasonId,
    nationalityCode,
    (value) => parseBioRow(value),
    options,
  )
}
