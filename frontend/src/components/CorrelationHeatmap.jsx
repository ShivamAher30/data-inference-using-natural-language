import { useState } from 'react';

export default function CorrelationHeatmap({ data, title }) {
  const [selected, setSelected] = useState(null);
  const rows = new Map();
  const columns = new Set();
  for (const { x, y, value } of data) {
    if (x == null || y == null) continue;
    columns.add(x);
    if (!rows.has(y)) rows.set(y, new Map());
    rows.get(y).set(x, value);
  }
  if (!rows.size) return <p className="chart-empty">No correlation pairs are available.</p>;
  const display = name => String(name).trim().replaceAll('_', ' ');
  const active = selected && rows.get(selected.y)?.has(selected.x) ? selected : null;
  const value = active && rows.get(active.y).get(active.x);
  return <figure className="corr-map">
    {title && <figcaption>{title}</figcaption>}
    <div className="corr-scroll" role="region" aria-label="Correlation matrix" tabIndex={0}>
      <table><thead><tr><td/>{[...columns].map(x =>
        <th key={x} scope="col">{display(x)}</th>)}</tr></thead>
        <tbody>{[...rows].map(([y, cells]) => <tr key={y}><th scope="row">{display(y)}</th>
          {[...columns].map(x => {
            const v = cells.get(x);
            const available = Number.isFinite(v);
            const color = v < 0 ? 'var(--plot-orange)' : 'var(--plot-blue)';
            return <td key={x}><button type="button"
              aria-label={`${display(y)} and ${display(x)}: ${available ? v : 'unavailable'}`}
              aria-pressed={active?.x === x && active?.y === y}
              style={available ? {background: `color-mix(in srgb, ${color} ${Math.min(1,Math.abs(v))*54}%, var(--panel))`} : undefined}
              onClick={() => setSelected({x,y})}>{available ? v.toFixed(2) : 'N/A'}</button></td>;
          })}</tr>)}</tbody>
      </table>
    </div>
    <p>Orange −1 · Neutral 0 · Blue +1. Select a cell to inspect the pair.</p>
    <p aria-live="polite">{active && `${display(active.y)} × ${display(active.x)}: ${Number.isFinite(value) ? 'r = '+value.toFixed(3) : 'undefined (insufficient paired values or a constant column)'}.`}</p>
  </figure>;
}
