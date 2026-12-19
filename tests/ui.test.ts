import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../src/App.tsx'

interface FixtureMetadata {
  lastUpdated: string
  season: string
  snapshotId: string
  availableNationalities: string[]
}

const metadata: FixtureMetadata = {
  lastUpdated: '2026-12-07T06:51:53.451Z',
  season: '20262027',
  snapshotId: 'fixture-snapshot',
  availableNationalities: ['FIN'],
}

async function readSkaterFixture(): Promise<unknown> {
  const contents = await readFile(
    join(process.cwd(), 'tests', 'fixtures', 'skater-data.json'),
    'utf8',
  )
  return JSON.parse(contents) as unknown
}

function withNationality(rows: unknown, nationalityCode: string): unknown {
  if (!Array.isArray(rows)) {
    throw new Error('Skater fixture must be an array')
  }
  return rows.map((row) => {
    if (typeof row !== 'object' || row === null || Array.isArray(row)) {
      throw new Error('Skater fixture rows must be objects')
    }
    return { ...row, nationalityCode }
  })
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), { status })
}

function stubFetch(
  publishedMetadata: FixtureMetadata,
  rowsByNationality: Record<string, unknown>,
  failFirstSkaterRequest = false,
) {
  const requests: string[] = []
  let shouldFail = failFirstSkaterRequest
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    requests.push(url)

    if (url.endsWith('/data/metadata.json')) {
      return jsonResponse(publishedMetadata)
    }

    if (shouldFail && url.endsWith('-skaters.json')) {
      shouldFail = false
      return jsonResponse({ error: 'temporary failure' }, 503)
    }

    const nationalityCode = url.match(/\/([A-Z]{3})-skaters\.json$/)?.[1]
    const rows = nationalityCode === undefined
      ? undefined
      : rowsByNationality[nationalityCode]
    return rows === undefined
      ? jsonResponse({ error: 'not found' }, 404)
      : jsonResponse(rows)
  })

  vi.stubGlobal('fetch', fetchMock)
  return { requests, fetchMock }
}

beforeEach(() => {
  vi.stubEnv('BASE_URL', '/finns-nhl/')
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('NHL skater statistics UI', () => {
  it('loads the metadata-selected snapshot and renders all nine columns', async () => {
    const rows = await readSkaterFixture()
    const { requests } = stubFetch(metadata, { FIN: rows })

    render(createElement(App))

    expect(screen.getByRole('heading', {
      name: 'Finnish NHL Players - Skater Statistics',
    })).toBeTruthy()
    const table = await screen.findByRole('table', {
      name: 'NHL skater statistics',
    })
    expect(table).toBeTruthy()
    expect(screen.getAllByRole('columnheader').map((header) => header.textContent))
      .toEqual(['RANKING', 'NAME', 'TEAM', 'GP', 'G', 'A', 'PTS', 'PIM', '+/-'])
    const pointsHeader = screen.getByRole('columnheader', { name: 'PTS' })
    expect(pointsHeader.getAttribute('aria-sort')).toBe('descending')
    for (const row of table.querySelectorAll('tbody tr')) {
      expect(row.children[6].className).toBe(pointsHeader.className)
      expect(row.children[5].className).not.toBe(pointsHeader.className)
    }
    expect(screen.getByText('2026–27 Regular Season')).toBeTruthy()
    const updatedTime = screen.getByText(/Dec 7, 2026/)
    expect(updatedTime.textContent).toContain('UTC')
    expect(updatedTime.getAttribute('datetime')).toBe(metadata.lastUpdated)
    expect(screen.queryByRole('combobox')).toBeNull()
    expect(screen.getByText('Sebastian Aho')).toBeTruthy()
    expect(screen.getByText('+14')).toBeTruthy()
    expect(screen.getByText('0', { selector: 'td' })).toBeTruthy()
    expect(screen.getByText('-2')).toBeTruthy()
    expect(requests).toEqual([
      '/finns-nhl/data/metadata.json',
      '/finns-nhl/data/snapshots/fixture-snapshot/FIN-skaters.json',
    ])
  })

  it('shows a loading status until metadata and skater rows are available', async () => {
    const rows = await readSkaterFixture()
    let resolveMetadata: ((response: Response) => void) | undefined
    const metadataResponse = new Promise<Response>((resolve) => {
      resolveMetadata = resolve
    })
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => metadataResponse)
      .mockImplementationOnce(async () => jsonResponse(rows))
    vi.stubGlobal('fetch', fetchMock)

    render(createElement(App))

    expect(screen.getByRole('status').textContent).toContain(
      'Loading skater statistics',
    )
    resolveMetadata?.(jsonResponse(metadata))
    expect(await screen.findByRole('table')).toBeTruthy()
  })

  it('shows an error and retries failed requests', async () => {
    const rows = await readSkaterFixture()
    stubFetch(metadata, { FIN: rows }, true)

    render(createElement(App))

    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByText('Sebastian Aho')).toBeTruthy()
  })

  it('shows the nationality selector only when multiple countries are listed', async () => {
    const rows = await readSkaterFixture()
    const multiCountryMetadata: FixtureMetadata = {
      ...metadata,
      availableNationalities: ['FIN', 'SWE'],
    }
    const { requests } = stubFetch(multiCountryMetadata, {
      FIN: rows,
      SWE: withNationality(rows, 'SWE'),
    })

    render(createElement(App))

    const selector = await screen.findByRole('combobox', {
      name: 'Nationality',
    })
    expect(selector).toBeTruthy()
    fireEvent.change(selector, { target: { value: 'SWE' } })
    await waitFor(() => {
      expect(screen.getByRole('combobox')).toHaveProperty('value', 'SWE')
      expect(requests).toContain(
        '/finns-nhl/data/snapshots/fixture-snapshot/SWE-skaters.json',
      )
    })
  })

  it('reports an error when several countries are listed without FIN', async () => {
    const multiCountryMetadata: FixtureMetadata = {
      ...metadata,
      availableNationalities: ['SWE', 'USA'],
    }
    const { requests } = stubFetch(multiCountryMetadata, {})

    render(createElement(App))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('FIN is not available')
    expect(requests).toEqual(['/finns-nhl/data/metadata.json'])
  })
})
