export default function ChartValues({ data, columns }) {
  return (
    <details className="chart-values">
      <summary>Chart values <span>{data.length.toLocaleString()} rows</span></summary>
      <div className="chart-values-scroll" role="region" aria-label="Chart values table" tabIndex={0}>
        <table>
          <thead><tr>{columns.map(({ key, label }) => <th key={key} scope="col">{label}</th>)}</tr></thead>
          <tbody>
            {data.map((row, index) => (
              <tr key={index}>
                {columns.map(({ key }) => {
                  const value = row[key];
                  return <td key={key}>{typeof value === 'number'
                    ? value.toLocaleString(undefined, { maximumFractionDigits: 6 })
                    : value ?? '—'}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
