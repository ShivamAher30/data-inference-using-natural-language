import CorrelationHeatmap from './CorrelationHeatmap';
import {
  BarChart, Bar, LineChart, Line, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  ScatterChart, Scatter, ReferenceLine, Area, AreaChart, Legend,
  Brush, Rectangle,
} from 'recharts';

/* ── Color palette: curated, not random ── */
const CHART_COLORS = ['blue', 'orange', 'teal', 'rose', 'violet', 'gold', 'cyan', 'lime']
  .map(hue => `var(--plot-${hue})`);

const THEME = {
  bg: 'var(--paper)',
  grid: 'var(--chart-grid)',
  text: 'var(--muted)',
  textBright: 'var(--color-textMuted)',
  label: 'var(--ink)',
  axisLine: 'var(--rule)',
};

/* ── Number formatting: 1200 → 1.2K, 2500000 → 2.5M ── */
function formatNumber(value) {
  if (typeof value !== 'number' || isNaN(value)) return value;
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return (value / 1_000_000_000).toFixed(1).replace(/\.0$/, '') + 'B';
  if (abs >= 1_000_000) return (value / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
  if (abs >= 10_000) return (value / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  if (abs >= 1_000) return (value / 1_000).toFixed(1).replace(/\.0$/, '') + 'K';
  if (Number.isInteger(value)) return value.toLocaleString();
  return value.toFixed(2);
}

/* ── Full number for tooltips ── */
function formatFullNumber(value) {
  if (typeof value !== 'number' || isNaN(value)) return value;
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

/* ── Truncate long axis labels ── */
function truncateLabel(label, maxLen = 14) {
  if (typeof label !== 'string') return label;
  return label.length > maxLen ? label.slice(0, maxLen) + '…' : label;
}

/* ── Smart angle for axis labels ── */
function needsAngle(data) {
  if (!data || data.length === 0) return false;
  const avgLen = data.reduce((sum, d) => sum + String(d.name || '').length, 0) / data.length;
  return data.length > 6 || avgLen > 8;
}

/* ── Custom Tooltip ── */
function CustomTooltip({ active, payload, label, categoryColors }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="custom-tooltip">
      <p className="label">{payload[0]?.payload?.name ?? label}</p>
      {payload.map((entry, i) => (
        <div key={i} className="flex items-center gap-2 mt-1">
          <span
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: categoryColors?.get(entry.payload?.name) || entry.color }}
          />
          <span className="value">
            <span style={{ color: THEME.textBright }}>{entry.dataKey === entry.name && entry.name === 'value' ? 'Value' : entry.name || 'Value'}:</span>{' '}
            {formatFullNumber(entry.value)}
          </span>
        </div>
      ))}
    </div>
  );
}

/* ── Histogram Tooltip ── */
function HistogramTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const d = payload[0]?.payload;
  if (!d) return null;
  return (
    <div className="custom-tooltip">
      <p className="label">{d.range_start} – {d.range_end}</p>
      <div className="flex items-center gap-2 mt-1">
        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: 'var(--plot-teal)' }} />
        <span className="value">
          <span style={{ color: THEME.textBright }}>Count:</span> {d.count?.toLocaleString()}
        </span>
      </div>
    </div>
  );
}

/* ── Custom Pie Label ── */
/* ── Legend ── */
function CustomLegend({ payload = [] }) {
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-2 justify-center pt-3">
      {payload.map((entry, i) => (
        <div key={i} className="flex items-center gap-1.5 text-xs" style={{ color: THEME.textBright }}>
          <span className="w-2.5 h-2.5 rounded-sm shrink-0" style={{ background: entry.color }} />
          <span>{entry.value}</span>
        </div>
      ))}
    </div>
  );
}

/* ── Chart Wrapper with title and optional summary ── */
function ChartWrapper({ children, title, summary, height }) {
  return (
    <div className="w-full animate-fade-in">
      {title && (
        <div className="mb-4">
          <p className="text-[11px] text-textDim font-semibold uppercase tracking-[0.08em] flex items-center gap-2">
            <span className="w-1 h-3 rounded-full bg-primary/60" />
            {title}
          </p>
          {summary && (
            <p className="text-[11px] text-textMuted mt-1 pl-3">{summary}</p>
          )}
        </div>
      )}
      <div className="w-full" style={{ height: height || 320 }}>
        <ResponsiveContainer width="100%" height="100%">
          {children}
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ── Axis defaults ── */
const xAxisDefaults = (data, customProps = {}) => {
  const angle = needsAngle(data);
  return {
    dataKey: 'name',
    stroke: 'none',
    tick: {
      fill: THEME.text,
      fontSize: 11,
      fontFamily: 'Inter, sans-serif',
    },
    axisLine: false,
    tickLine: false,
    tickMargin: 7,
    minTickGap: 12,
    angle: angle ? -30 : 0,
    textAnchor: angle ? 'end' : 'middle',
    height: angle ? 53 : 28,
    tickFormatter: (v) => truncateLabel(v),
    ...customProps,
  };
};

const yAxisDefaults = {
  stroke: 'none',
  tick: {
    fill: THEME.text,
    fontSize: 11,
    fontFamily: 'Inter, sans-serif',
  },
  axisLine: false,
  tickLine: false,
  tickFormatter: formatNumber,
  tickCount: 5,
  width: 48,
};

const gridDefaults = {
  stroke: THEME.grid,
  vertical: false,
};

const brushDefaults = {
  dataKey: 'name',
  height: 24,
  stroke: 'var(--rule)',
  fill: 'var(--paper)',
  tickFormatter: () => '',
};

export default function ChartRenderer({ data, chartType, chartKeys, title, height, seriesLabel }) {
  if (!data || data.length === 0) return null;

  const keys = chartKeys || Object.keys(data[0]).filter(
    k => k !== 'name' && k !== 'index' && k !== 'is_anomaly' && k !== 'label'
      && k !== 'range_start' && k !== 'range_end' && k !== 'x' && k !== 'y'
      && k !== 'outliers' && k !== 'q1' && k !== 'q3' && k !== 'median'
      && k !== 'min' && k !== 'max' && k !== 'mean'
  );

  const colorByCategory = chartType === 'pie' || (keys.length === 1 &&
    ['bar', 'horizontal_bar', 'grouped_bar'].includes(chartType) &&
    !data.every(row => /^\d{4}-\d{2}-\d{2}$/.test(row.name)));
  const categoryColors = colorByCategory ? new Map(
    [...new Set(data.map(row => row.name))].sort().map((name, i) => [name, CHART_COLORS[i % CHART_COLORS.length]])
  ) : null;
  const categoryCells = categoryColors && data.map((row, i) => <Cell key={i} fill={categoryColors.get(row.name)}/>);

  const showBrush = data.length > 15 && !['pie', 'heatmap', 'box', 'scatter_xy', 'anomaly_scatter'].includes(chartType);

  // ── Histogram ──
  if (chartType === 'histogram') {
    return (
      <ChartWrapper title={title}>
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>

          <CartesianGrid {...gridDefaults} />
          <XAxis {...xAxisDefaults(data)} />
          <YAxis {...yAxisDefaults} allowDecimals={false} />
          <Tooltip content={<HistogramTooltip />} cursor={{ fill: 'rgba(33,100,88,0.04)' }} />
          <Bar dataKey="count" fill="var(--plot-teal)" radius={[3, 3, 0, 0]} maxBarSize={50} />
          {showBrush && <Brush {...brushDefaults} />}
        </BarChart>
      </ChartWrapper>
    );
  }

  // ── Box Plot (custom) ──
  if (chartType === 'box') {
    const d = data[0];
    if (!d) return null;
    const allValues = [d.min, d.q1, d.median, d.q3, d.max, ...(d.outliers || [])];
    const boxMin = Math.min(...allValues);
    const boxMax = Math.max(...allValues);
    const padding = (boxMax - boxMin) * 0.1 || 1;

    return (
      <ChartWrapper title={title}>
        <BarChart
          data={[{
            name: d.name,
            bottom: d.q1,
            box: d.q3 - d.q1,
            median: d.median,
            min: d.min,
            max: d.max,
            mean: d.mean,
          }]}
          margin={{ top: 20, right: 40, left: 40, bottom: 20 }}
          layout="vertical"
        >
          <CartesianGrid {...gridDefaults} horizontal={false} vertical />
          <XAxis
            type="number"
            domain={[boxMin - padding, boxMax + padding]}
            stroke="none"
            tick={{ fill: THEME.text, fontSize: 10, fontFamily: 'Inter' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatNumber}
          />
          <YAxis
            type="category"
            dataKey="name"
            stroke="none"
            tick={{ fill: THEME.textBright, fontSize: 11, fontFamily: 'Inter' }}
            axisLine={false}
            tickLine={false}
            width={60}
          />
          {/* IQR Box */}
          <Bar dataKey="bottom" stackId="box" fill="transparent" barSize={32} />
          <Bar dataKey="box" stackId="box" fill="var(--plot-cyan)" stroke="var(--plot-blue)" strokeWidth={1.5} radius={[4, 4, 4, 4]} barSize={32} />
          {/* Whiskers and median line */}
          <ReferenceLine x={d.median} stroke="var(--plot-blue)" strokeWidth={2.5} strokeDasharray="" label={{ value: `Median: ${formatNumber(d.median)}`, position: 'top', fill: THEME.textBright, fontSize: 10 }} />
          <ReferenceLine x={d.min} stroke={THEME.text} strokeWidth={1} strokeDasharray="4 4" label={{ value: `Min: ${formatNumber(d.min)}`, position: 'bottom', fill: THEME.text, fontSize: 9 }} />
          <ReferenceLine x={d.max} stroke={THEME.text} strokeWidth={1} strokeDasharray="4 4" label={{ value: `Max: ${formatNumber(d.max)}`, position: 'bottom', fill: THEME.text, fontSize: 9 }} />
          {d.mean && (
            <ReferenceLine x={d.mean} stroke="var(--color-warning)" strokeWidth={1.5} strokeDasharray="6 3" label={{ value: `Mean: ${formatNumber(d.mean)}`, position: 'top', fill: 'var(--color-warning)', fontSize: 9 }} />
          )}
          <Tooltip content={<BoxTooltip data={d} />} />
        </BarChart>
      </ChartWrapper>
    );
  }

  // ── Heatmap ──
  if (chartType === 'heatmap') {
    return <CorrelationHeatmap data={data} title={title}/>;
  }

  // ── Scatter XY ──
  if (chartType === 'scatter_xy') {
    const xKey = chartKeys?.[0] || 'x';
    const yKey = chartKeys?.[1] || 'y';
    return (
      <ChartWrapper title={title}>
        <ScatterChart margin={{ top: 8, right: 20, left: 0, bottom: 4 }}>
          <CartesianGrid {...gridDefaults} vertical />
          <XAxis
            type="number"
            domain={['auto', 'auto']}
            dataKey="x"
            name={xKey}
            stroke="none"
            tick={{ fill: THEME.text, fontSize: 10, fontFamily: 'Inter' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatNumber}
            height={40}
            label={{ value: xKey, position: 'insideBottom', offset: -2, fill: THEME.text, fontSize: 10 }}
          />
          <YAxis
            type="number"
            domain={['auto', 'auto']}
            dataKey="y"
            name={yKey}
            {...yAxisDefaults}
            label={{ value: yKey, angle: -90, position: 'insideLeft', offset: 10, fill: THEME.text, fontSize: 10 }}
          />
          <Tooltip
            content={({ active, payload }) => {
              if (!active || !payload?.length) return null;
              const pt = payload[0]?.payload;
              return (
                <div className="custom-tooltip">
                  <p className="label">{xKey}: {formatFullNumber(pt?.x)}</p>
                  <p className="value" style={{ marginTop: 4 }}>{yKey}: {formatFullNumber(pt?.y)}</p>
                </div>
              );
            }}
          />
          <Scatter data={data} fill="var(--plot-blue)" opacity={0.8} r={4} />
        </ScatterChart>
      </ChartWrapper>
    );
  }

  // ── Bar Chart ──
  if (chartType === 'bar') {
    return (
      <ChartWrapper title={title} height={height}>
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>

          <CartesianGrid {...gridDefaults} />
          <XAxis {...xAxisDefaults(data)} />
          <YAxis {...yAxisDefaults} />
          <Tooltip content={<CustomTooltip categoryColors={categoryColors} />} cursor={{ fill: 'rgba(33,100,88,0.04)' }} />
          {keys.length > 1 && <Legend content={<CustomLegend />} />}
          {keys.map((key, i) => (
            <Bar
              key={key}
              dataKey={key}
              name={key === 'value' ? seriesLabel : undefined}
              fill={CHART_COLORS[i % CHART_COLORS.length]}
              radius={[5, 5, 0, 0]}
              maxBarSize={42}
            >{categoryCells}</Bar>
          ))}
          {showBrush && <Brush {...brushDefaults} />}
        </BarChart>
      </ChartWrapper>
    );
  }

  // ── Grouped Bar ──
  if (chartType === 'grouped_bar') {
    return (
      <ChartWrapper title={title}>
        <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
          <CartesianGrid {...gridDefaults} />
          <XAxis {...xAxisDefaults(data)} />
          <YAxis {...yAxisDefaults} />
          <Tooltip content={<CustomTooltip categoryColors={categoryColors} />} cursor={{ fill: 'rgba(33,100,88,0.04)' }} />
          {keys.length > 1 && <Legend content={<CustomLegend />} />}
          {keys.map((key, i) => (
            <Bar
              key={key}
              dataKey={key}
              fill={CHART_COLORS[i % CHART_COLORS.length]}
              radius={[4, 4, 0, 0]}
              maxBarSize={32}
            >{categoryCells}</Bar>
          ))}
          {showBrush && <Brush {...brushDefaults} />}
        </BarChart>
      </ChartWrapper>
    );
  }

  // ── Horizontal Bar ──
  if (chartType === 'horizontal_bar') {
    return (
      <ChartWrapper title={title}>
        <BarChart data={data} layout="vertical" margin={{ top: 8, right: 24, left: 8, bottom: 4 }}>
          <CartesianGrid {...gridDefaults} horizontal={false} vertical />
          <XAxis
            type="number"
            stroke="none"
            tick={{ fill: THEME.text, fontSize: 10, fontFamily: 'Inter' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatNumber}
          />
          <YAxis
            type="category"
            dataKey="name"
            stroke="none"
            tick={{ fill: THEME.textBright, fontSize: 10, fontFamily: 'Inter' }}
            axisLine={false}
            tickLine={false}
            width={85}
            tickFormatter={(v) => truncateLabel(v, 12)}
          />
          <Tooltip content={<CustomTooltip categoryColors={categoryColors} />} cursor={{ fill: 'rgba(33,100,88,0.04)' }} />
          {keys.map((key, i) => (
            <Bar
              key={key}
              dataKey={key}
              fill={CHART_COLORS[i % CHART_COLORS.length]}
              radius={[0, 5, 5, 0]}
              maxBarSize={20}
            >{categoryCells}</Bar>
          ))}
        </BarChart>
      </ChartWrapper>
    );
  }

  // ── Line / Area Chart ──
  if (chartType === 'line') {
    const chronological = data.length > 1 &&
      data.every(row => /^\d{4}-\d{2}-\d{2}$/.test(row.name) && Number.isFinite(Date.parse(row.name)));
    const points = chronological
      ? data.map(row => ({ ...row, date: Date.parse(row.name) })).sort((a, b) => a.date - b.date)
      : data;
    let timeAxis = {};
    if (chronological) {
      const length = Math.min(6, points.length);
      const formatter = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC',
        year: points[0].name.slice(0, 4) === points.at(-1).name.slice(0, 4) ? undefined : '2-digit' });
      timeAxis = {
        dataKey: 'date', type: 'number', domain: ['dataMin', 'dataMax'],
        ticks: Array.from({ length }, (_, i) => points[Math.round(i * (points.length - 1) / (length - 1))].date),
        tickFormatter: value => formatter.format(value),
      };
    }
    return (
      <ChartWrapper title={title} height={height}>
        <AreaChart data={points} margin={{ top: 8, right: 19, left: 0, bottom: 4 }}>

          <CartesianGrid {...gridDefaults} />
          <XAxis {...xAxisDefaults(points, timeAxis)} />
          <YAxis {...yAxisDefaults} />
          <Tooltip content={<CustomTooltip categoryColors={categoryColors} />} />
          {keys.length > 1 && <Legend content={<CustomLegend />} />}
          {keys.map((key, i) => (
            <Area
              key={key}
              type="linear"
              dataKey={key}
              name={key === 'value' ? seriesLabel : undefined}
              stroke={CHART_COLORS[i % CHART_COLORS.length]}
              strokeWidth={2.7}
              strokeDasharray={i % 2 ? '6 3' : undefined}
              fill={CHART_COLORS[i % CHART_COLORS.length]}
              fillOpacity={0.12}
              dot={data.length <= 12 ? { r: 3, strokeWidth: 0 } : false}
              activeDot={{
                r: 4,
                fill: CHART_COLORS[i % CHART_COLORS.length],
                stroke: 'var(--paper)',
                strokeWidth: 2,
              }}
            />
          ))}
          {showBrush && <Brush {...brushDefaults} />}
        </AreaChart>
      </ChartWrapper>
    );
  }

  // ── Pie Chart ──
  if (chartType === 'pie') {
    const valueKey = keys[0] || 'value';
    const total = data.reduce((sum, row) => sum + Number(row[valueKey]), 0);
    if (!Number.isFinite(total) || total <= 0 || data.some(row => Number(row[valueKey]) < 0)) {
      return <p className="chart-empty">A share chart requires nonnegative values and a positive total. Use a bar chart to see these values.</p>;
    }
    const shares = data.map(row => ({
      color: categoryColors.get(row.name),
      value: `${row.name} · ${(Number(row[valueKey]) / total).toLocaleString(undefined, { style: 'percent', maximumFractionDigits: 1 })}`,
    }));
    return (
      <ChartWrapper title={title} height={height}>
        <PieChart>

          <Pie
            data={data}
            dataKey={valueKey}
            nameKey="name"
            cx="50%"
            cy="50%"
            innerRadius="51%"
            outerRadius="82%"
            paddingAngle={2}
            strokeWidth={0}
            labelLine={false}
          >
            {categoryCells}
          </Pie>
          <Tooltip content={<CustomTooltip categoryColors={categoryColors} />} />
          <Legend
            content={() => <CustomLegend payload={shares}/>}
            layout="horizontal"
            align="center"
            verticalAlign="bottom"
          />
        </PieChart>
      </ChartWrapper>
    );
  }

  // ── Anomaly Scatter ──
  if (chartType === 'anomaly_scatter') {
    const normal = data.filter(d => !d.is_anomaly);
    const anomalies = data.filter(d => d.is_anomaly);
    return (
      <ChartWrapper title={title || 'Anomaly Detection'}>
        <ScatterChart margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>
          <CartesianGrid {...gridDefaults} vertical />
          <XAxis
            dataKey="index"
            name="Index"
            stroke="none"
            tick={{ fill: THEME.text, fontSize: 10, fontFamily: 'Inter' }}
            axisLine={false}
            tickLine={false}
            tickFormatter={formatNumber}
          />
          <YAxis
            dataKey="value"
            name="Value"
            {...yAxisDefaults}
          />
          <Tooltip content={<CustomTooltip categoryColors={categoryColors} />} />
          <Scatter name="Normal" data={normal} fill="var(--plot-blue)" opacity={0.7} r={3} />
          <Scatter name="Anomaly" data={anomalies} fill="var(--color-error)" opacity={0.85} r={6} shape="diamond" />
          <Legend content={<CustomLegend />} />
        </ScatterChart>
      </ChartWrapper>
    );
  }

  // ── Fallback: Bar ──
  return (
    <ChartWrapper title={title}>
      <BarChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 4 }}>

        <CartesianGrid {...gridDefaults} />
        <XAxis {...xAxisDefaults(data)} />
        <YAxis {...yAxisDefaults} />
        <Tooltip content={<CustomTooltip categoryColors={categoryColors} />} cursor={{ fill: 'rgba(33,100,88,0.04)' }} />
        {keys.length > 1 && <Legend content={<CustomLegend />} />}
        {keys.map((key, i) => (
          <Bar
            key={key}
            dataKey={key}
            fill={CHART_COLORS[i % CHART_COLORS.length]}
            radius={[5, 5, 0, 0]}
            maxBarSize={42}
          />
        ))}
        {showBrush && <Brush {...brushDefaults} />}
      </BarChart>
    </ChartWrapper>
  );
}

/* ── Box Plot Tooltip ── */
function BoxTooltip({ data: d }) {
  if (!d) return null;
  return (
    <div className="custom-tooltip">
      <p className="label">{d.name}</p>
      <div style={{ marginTop: 4, fontSize: 11, color: THEME.textBright }}>
        <div>Min: {formatFullNumber(d.min)}</div>
        <div>Q1: {formatFullNumber(d.q1)}</div>
        <div>Median: {formatFullNumber(d.median)}</div>
        <div>Q3: {formatFullNumber(d.q3)}</div>
        <div>Max: {formatFullNumber(d.max)}</div>
        {d.mean !== undefined && <div>Mean: {formatFullNumber(d.mean)}</div>}
        {d.outliers?.length > 0 && <div style={{ color: 'var(--color-error)', marginTop: 4 }}>Outliers: {d.outliers.length}</div>}
      </div>
    </div>
  );
}
