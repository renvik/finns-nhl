// @vitest-environment node

import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { stageSnapshot } from '../scripts/stage-snapshot.ts'

async function withRepository(run: (directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(join(tmpdir(), 'nhl-stage-'))
  const git = (...args: string[]) => execFileSync('git', args, {
    cwd: directory,
    encoding: 'utf8',
  })

  try {
    git('init', '-q')
    git('config', 'user.name', 'Test')
    git('config', 'user.email', 'test@example.invalid')
    await mkdir(join(directory, 'public', 'data'), { recursive: true })
    await writeFile(join(directory, 'public', 'data', 'metadata.json'), '{}\n')
    git('add', '.')
    git('commit', '-qm', 'Initial metadata')
    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

async function writeSnapshot(directory: string, codes: string[]): Promise<void> {
  const dataDirectory = join(directory, 'public', 'data')
  const snapshotDirectory = join(dataDirectory, 'snapshots', 'new-snapshot')
  const fixture = await readFile(
    fileURLToPath(new URL('./fixtures/skater-data.json', import.meta.url)),
    'utf8',
  )
  await mkdir(snapshotDirectory, { recursive: true })
  await writeFile(join(dataDirectory, 'metadata.json'), JSON.stringify({
    snapshotId: 'new-snapshot',
    availableNationalities: codes,
  }))
  for (const code of codes) {
    await writeFile(join(snapshotDirectory, `${code}-skaters.json`), fixture)
  }
}

describe('snapshot staging', () => {
  it('stages metadata and every new nationality file, but not unrelated files', async () => {
    await withRepository(async (directory) => {
      await writeSnapshot(directory, ['FIN', 'SWE'])
      await writeFile(join(directory, 'unrelated.txt'), 'not for publication')

      await stageSnapshot(directory)

      const staged = execFileSync('git', ['diff', '--cached', '--name-only'], {
        cwd: directory,
        encoding: 'utf8',
      }).trim().split('\n')
      expect(staged).toEqual([
        'public/data/metadata.json',
        'public/data/snapshots/new-snapshot/FIN-skaters.json',
        'public/data/snapshots/new-snapshot/SWE-skaters.json',
      ])
    })
  })

  it('rejects a missing snapshot file before staging anything', async () => {
    await withRepository(async (directory) => {
      await writeSnapshot(directory, ['FIN', 'SWE'])
      await rm(join(directory, 'public', 'data', 'snapshots', 'new-snapshot', 'SWE-skaters.json'))

      await expect(stageSnapshot(directory)).rejects.toThrow()
      expect(execFileSync('git', ['diff', '--cached', '--name-only'], {
        cwd: directory,
        encoding: 'utf8',
      })).toBe('')
    })
  })

  it('rejects unsafe metadata and unrelated staged changes', async () => {
    await withRepository(async (directory) => {
      await writeSnapshot(directory, ['FIN'])
      await writeFile(join(directory, 'public', 'data', 'metadata.json'), JSON.stringify({
        snapshotId: '../outside',
        availableNationalities: ['FIN'],
      }))
      await expect(stageSnapshot(directory)).rejects.toThrow('invalid snapshot ID')

      await writeSnapshot(directory, ['FIN'])
      await writeFile(join(directory, 'unrelated.txt'), 'already staged')
      execFileSync('git', ['add', 'unrelated.txt'], { cwd: directory })
      await expect(stageSnapshot(directory)).rejects.toThrow('existing staged changes')
    })
  })

  it('rejects a snapshot that was already committed', async () => {
    await withRepository(async (directory) => {
      await writeSnapshot(directory, ['FIN'])
      execFileSync('git', ['add', '.'], { cwd: directory })
      execFileSync('git', ['commit', '-qm', 'Publish first snapshot'], { cwd: directory })
      await writeFile(join(directory, 'public', 'data', 'metadata.json'), JSON.stringify({
        snapshotId: 'new-snapshot',
        availableNationalities: ['FIN'],
        lastUpdated: '2026-12-10T00:00:00.000Z',
      }))

      await expect(stageSnapshot(directory)).rejects.toThrow('new complete snapshot')
    })
  })
})
