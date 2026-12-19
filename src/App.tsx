import styles from './App.module.css'
import { formatLastUpdated, formatSeason } from './data/skaterData.ts'
import { useSkaterData } from './useSkaterData.ts'

const TABLE_HEADERS = [
  'RANKING',
  'NAME',
  'TEAM',
  'GP',
  'G',
  'A',
  'PTS',
  'PIM',
  '+/-',
]

function formatPlusMinus(value: number): string {
  return value > 0 ? `+${value}` : String(value)
}

function App() {
  const { state, selectNationality, retry } = useSkaterData()

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <h1>Finnish NHL Players - Skater Statistics</h1>
      </header>

      {state.status === 'loading' && (
        <p className={styles.status} role="status">
          Loading skater statistics…
        </p>
      )}

      {state.status === 'error' && (
        <section className={styles.error} role="alert">
          <p>Unable to load skater data: {state.message}</p>
          <button type="button" onClick={retry}>
            Retry
          </button>
        </section>
      )}

      {state.status === 'ready' && (
        <>
          <section className={styles.metadataBar} aria-label="Season information">
            <p className={styles.season}>
              {formatSeason(state.metadata.season)}
            </p>
            <p className={styles.updated}>
              <span>Last updated</span>
              <time dateTime={state.metadata.lastUpdated}>
                {formatLastUpdated(state.metadata.lastUpdated)}
              </time>
            </p>
            {state.metadata.availableNationalities.length > 1 && (
              <label className={styles.nationality}>
                <span>Nationality</span>
                <select
                  value={state.nationalityCode}
                  onChange={(event) => selectNationality(event.target.value)}
                >
                  {state.metadata.availableNationalities.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </section>

          <div className={styles.tableScroll}>
            <table className={styles.table} aria-label="NHL skater statistics">
              <thead>
                <tr>
                  {TABLE_HEADERS.map((header, index) => (
                    <th
                      key={header}
                      className={header === 'PTS'
                        ? `${styles.numeric} ${styles.points}`
                        : index === 1 || index === 2 ? undefined : styles.numeric}
                      scope="col"
                      aria-sort={header === 'PTS' ? 'descending' : undefined}
                    >
                      {header}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {state.rows.map((row) => (
                  <tr key={row.playerId}>
                    <td className={styles.numeric}>{row.rank}</td>
                    <th scope="row">{row.name}</th>
                    <td>{row.team}</td>
                    <td className={styles.numeric}>{row.gp}</td>
                    <td className={styles.numeric}>{row.g}</td>
                    <td className={styles.numeric}>{row.a}</td>
                    <td className={`${styles.numeric} ${styles.points}`}>{row.pts}</td>
                    <td className={styles.numeric}>{row.pim}</td>
                    <td className={styles.numeric}>
                      {formatPlusMinus(row.plusMinus)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </main>
  )
}

export default App
