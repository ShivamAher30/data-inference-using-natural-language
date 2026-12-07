import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  BarChart3, LineChart, PieChart, ScatterChart, Activity,
  TrendingUp, Layers, GitBranch, ChartNoAxesColumn, Loader2,
  LayoutGrid, ChevronDown, ChevronRight, Target, Boxes,
} from 'lucide-react';
import { getDatasetProfile, renderSuggestionChart } from '../api';
import ChartRenderer from './ChartRenderer';
import ChartControls from './ChartControls';
import InsightCards from './InsightCards';
import ChartValues from './ChartValues';

const CATEGORY_ICONS = {
  Trends: TrendingUp,
  Comparisons: BarChart3,
  Distributions: Activity,
  Relationships: GitBranch,
  Compositions: PieChart,
};

const CATEGORY_COLORS = {
  Trends: 'var(--color-info)',
  Comparisons: 'var(--accent)',
  Distributions: 'var(--color-warning)',
  Relationships: 'var(--color-tertiary)',
  Compositions: 'var(--color-success)',
};

const CHART_TYPE_ICONS = {
  bar: BarChart3,
  grouped_bar: BarChart3,
  line: LineChart,
  pie: PieChart,
  scatter: ScatterChart,
  histogram: Activity,
  box: Target,
  heatmap: LayoutGrid,
};

const aggregationLabels = { sum: 'Total', mean: 'Average', count: 'Count', min: 'Minimum', max: 'Maximum' };

function fieldLabel(name) {
  const label = name.trim().replaceAll('_', ' ');
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function describeChart(suggestion, aggregation) {
  const [first, second] = suggestion.columns.map(fieldLabel);
  switch (suggestion.chart_type) {
    case 'histogram':
      return { y: 'Observations per bin', columns: [
        { key: 'range_start', label: 'Bin start' }, { key: 'range_end', label: 'Bin end' }, { key: 'count', label: 'Observations' },
      ] };
    case 'scatter':
      return { columns: [{ key: 'x', label: first }, { key: 'y', label: second }] };
    case 'heatmap':
      return { columns: [{ key: 'x', label: 'Column' }, { key: 'y', label: 'Row' }, { key: 'value', label: 'Correlation' }] };
    case 'box':
      return { columns: [
        { key: 'min', label: 'Lower whisker' }, { key: 'q1', label: 'First quartile' },
        { key: 'median', label: 'Median' }, { key: 'q3', label: 'Third quartile' }, { key: 'max', label: 'Upper whisker' },
      ] };
    default: {
      const value = second ? `${aggregationLabels[aggregation]} · ${second}` : 'Records';
      return { y: value, columns: [{ key: 'name', label: first }, { key: 'value', label: value }] };
    }
  }
}

export default function DataExplorer({ schema, uploadResult }) {
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeChart, setActiveChart] = useState(null);
  const [activeChartData, setActiveChartData] = useState(null);
  const [chartLoading, setChartLoading] = useState(false);
  const [chartError, setChartError] = useState('');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState({});
  const chartHeading = useRef(null);
  const [customization, setCustomization] = useState({
    aggregation: 'sum',
    sort_by: null,
    filters: {},
    chart_type_override: null,
  });

  // Fetch profile on mount
  useEffect(() => {
    let cancelled = false;
    const fetchProfile = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await getDatasetProfile();
        if (!cancelled) {
          setProfile(data);
          // Auto-expand first two categories
          const cats = [...new Set(data.suggestions.map((s) => s.category))];
          const expanded = {};
          cats.slice(0, 2).forEach((c) => (expanded[c] = true));
          setExpandedCategories(expanded);

          // Auto-select first pre-rendered chart
          if (data.pre_rendered && Object.keys(data.pre_rendered).length > 0) {
            const firstKey = Object.keys(data.pre_rendered)[0];
            const firstSuggestion = data.suggestions.find((s) => s.id === firstKey);
            if (firstSuggestion) {
              setActiveChart(firstSuggestion);
              setActiveChartData(data.pre_rendered[firstKey]);
            }
          }
        }
      } catch (err) {
        if (!cancelled) setError(err.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    fetchProfile();
    return () => { cancelled = true; };
  }, [schema]);

  // Render a specific chart
  const handleSelectSuggestion = useCallback(async (suggestion) => {
    setActiveChart(suggestion);
    setChartError('');
    setChartLoading(true);
    requestAnimationFrame(() => chartHeading.current?.scrollIntoView({
      block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    }));
    setCustomization({
      aggregation: 'sum',
      sort_by: null,
      filters: {},
      chart_type_override: null,
    });

    // Check pre-rendered cache
    if (profile?.pre_rendered?.[suggestion.id]) {
      setActiveChartData(profile.pre_rendered[suggestion.id]);
      setChartLoading(false);
      return;
    }

    try {
      const result = await renderSuggestionChart(suggestion.id);
      setActiveChartData(result);
    } catch (err) {
      setActiveChartData(null);
      setChartError(err.message);
    } finally {
      setChartLoading(false);
    }
  }, [profile]);

  // Re-render with customization
  const handleCustomizationChange = useCallback(async (updates) => {
    const newCustomization = { ...customization, ...updates };
    setCustomization(newCustomization);
    if (!activeChart || 'chart_type_override' in updates) return;

    setChartLoading(true);
    setChartError('');
    try {
      const result = await renderSuggestionChart(activeChart.id, {
        aggregation: newCustomization.aggregation,
        sort_by: newCustomization.sort_by,
        filters: newCustomization.filters,
      });
      setActiveChartData(result);
    } catch (err) {
      setCustomization(customization);
      setChartError(err.message);
    } finally {
      setChartLoading(false);
    }
  }, [customization, activeChart]);

  useEffect(() => {
    if (!isFullscreen) return;
    const exit = event => {
      if (event.key === 'Escape') setIsFullscreen(false);
    };
    window.addEventListener('keydown', exit);
    return () => window.removeEventListener('keydown', exit);
  }, [isFullscreen]);

  const toggleCategory = (cat) => {
    setExpandedCategories((prev) => ({ ...prev, [cat]: !prev[cat] }));
  };

  if (loading) {
    return (
      <div className="explorer-loading">
        <div className="explorer-loading-spinner">
          <Loader2 size={24} className="animate-spin" style={{ color: 'var(--accent)' }} />
        </div>
        <p>Analyzing your dataset…</p>
        <span>Detecting patterns, correlations, and optimal visualizations</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="explorer-loading">
        <p style={{ color: 'var(--color-error)' }}>Failed to profile dataset: {error}</p>
      </div>
    );
  }

  if (!profile) return null;

  const { suggestions, insights, summary, quality_score, filter_options } = profile;
  const chartType = customization.chart_type_override || activeChartData?.chart_type;
  const chartDetails = activeChart && describeChart(activeChart, customization.aggregation);
  const groupedSuggestions = {};
  suggestions.forEach((s) => {
    if (!groupedSuggestions[s.category]) groupedSuggestions[s.category] = [];
    groupedSuggestions[s.category].push(s);
  });

  return (
    <div className={`data-explorer ${isFullscreen ? 'fullscreen' : ''}`}>
      {/* ── Dataset Overview ── */}
      <div className="explorer-header animate-fade-in">
        <div className="explorer-title-row">
          <div className="explorer-title">
            <div><h2>Data explorer</h2><p>{uploadResult?.filename || 'Uploaded dataset'}</p></div>
          </div>
          <div className="quality-reading"><span>Data quality</span><strong>{Math.round(quality_score)}<small> / 100</small></strong></div>
        </div>

        <div className="explorer-stats">
          <div className="explorer-stat">
            <span className="stat-value">{summary.rows?.toLocaleString()}</span>
            <span className="stat-label">Rows</span>
          </div>
          <div className="explorer-stat">
            <span className="stat-value">{summary.columns}</span>
            <span className="stat-label">Columns</span>
          </div>
          <div className="explorer-stat">
            <span className="stat-value">{summary.numeric_count}</span>
            <span className="stat-label">Numeric</span>
          </div>
          <div className="explorer-stat">
            <span className="stat-value">{summary.categorical_count}</span>
            <span className="stat-label">Categorical</span>
          </div>
          {summary.date_count > 0 && (
            <div className="explorer-stat">
              <span className="stat-value">{summary.date_count}</span>
              <span className="stat-label">Date</span>
            </div>
          )}
          {summary.missing_pct > 0 && (
            <div className="explorer-stat warn">
              <span className="stat-value">{summary.missing_pct}%</span>
              <span className="stat-label">Missing</span>
            </div>
          )}
        </div>
      </div>

      {/* ── Active Chart ── */}
      {activeChart && (
        <section className={`explorer-chart-area ${isFullscreen ? 'chart-fullscreen' : ''}`} aria-labelledby="active-chart-title">
          <header className="active-chart-heading" ref={chartHeading}>
            <h3 id="active-chart-title">{fieldLabel(activeChart.label)}</h3>
            <p>{activeChart.reason}</p>
          </header>
          <ChartControls
            suggestion={activeChart}
            currentChartType={customization.chart_type_override || activeChart.chart_type}
            currentAggregation={customization.aggregation}
            currentSort={customization.sort_by}
            activeFilters={customization.filters}
            filterOptions={filter_options}
            isFullscreen={isFullscreen}
            busy={chartLoading}
            onChartTypeChange={(type) =>
              handleCustomizationChange({ chart_type_override: type })
            }
            onAggregationChange={(agg) =>
              handleCustomizationChange({ aggregation: agg })
            }
            onSortChange={(sort) =>
              handleCustomizationChange({ sort_by: sort })
            }
            onFilterChange={(col, vals) => {
              const newFilters = { ...customization.filters };
              if (vals) {
                newFilters[col] = vals;
              } else {
                delete newFilters[col];
              }
              handleCustomizationChange({ filters: newFilters });
            }}
            onFullscreen={() => setIsFullscreen(!isFullscreen)}
          />

          {chartError && <p className="demo-alert" role="alert">{chartError}</p>}
          {chartDetails.y && chartType !== 'pie' && <p className="chart-axis-title">{chartDetails.y}</p>}
          <div className="explorer-chart-content" aria-busy={chartLoading}>
            {chartLoading ? (
              <div className="explorer-chart-loading">
                <Loader2 size={20} className="animate-spin" style={{ color: 'var(--accent)' }} />
                <span>Rendering chart…</span>
              </div>
            ) : activeChartData?.chart_data?.length ? (
              <ChartRenderer
                data={activeChartData.chart_data}
                chartType={chartType}
                chartKeys={activeChartData.chart_keys}
                seriesLabel={chartDetails.y}
              />
            ) : (
              <p className="text-textDim text-sm text-center py-12">
                No values to display. Try another suggestion or adjust the filters.
              </p>
            )}
          </div>
          {!chartLoading && !!activeChartData?.chart_data?.length && (
            <ChartValues data={activeChartData.chart_data} columns={chartDetails.columns}/>
          )}
        </section>
      )}

      {/* ── Auto Insights ── */}
      {insights.length > 0 && (
        <div className="explorer-section animate-fade-in" style={{ animationDelay: '0.1s' }}>
          <h3 className="explorer-section-title">
            <ChartNoAxesColumn size={14} /> Key Insights
            <span className="insight-count">{insights.length}</span>
          </h3>
          <InsightCards insights={insights} />
        </div>
      )}

      {/* ── Smart Chart Suggestions ── */}
      <div className="explorer-section animate-fade-in" style={{ animationDelay: '0.2s' }}>
        <h3 className="explorer-section-title">
          <Boxes size={14} /> Recommended Visualizations
          <span className="insight-count">{suggestions.length}</span>
        </h3>

        <div className="suggestion-categories">
          {Object.entries(groupedSuggestions).map(([category, items]) => {
            const CatIcon = CATEGORY_ICONS[category] || BarChart3;
            const catColor = CATEGORY_COLORS[category] || 'var(--accent)';
            const isExpanded = expandedCategories[category];

            return (
              <div key={category} className="suggestion-category">
                <button
                  className="category-header"
                  aria-expanded={isExpanded}
                  onClick={() => toggleCategory(category)}
                >
                  <div className="category-header-left">
                    <CatIcon size={14} style={{ color: catColor }} />
                    <span>{category}</span>
                    <span className="category-count" style={{ color: catColor }}>{items.length}</span>
                  </div>
                  {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>

                {isExpanded && (
                  <div className="suggestion-grid animate-fade-in">
                    {items.map((s) => {
                      const Icon = CHART_TYPE_ICONS[s.chart_type] || BarChart3;
                      const isActive = activeChart?.id === s.id;

                      return (
                        <button
                          key={s.id}
                          aria-pressed={isActive}
                          disabled={chartLoading}
                          onClick={() => handleSelectSuggestion(s)}
                          className={`suggestion-card ${isActive ? 'active' : ''}`}
                        >
                          <div className="suggestion-card-header">
                            <Icon size={15} style={{ color: catColor }} />
                            <span className="suggestion-chart-type">{s.chart_type.replace('_', ' ')}</span>
                          </div>
                          <p className="suggestion-label">{s.label}</p>
                          <p className="suggestion-reason">{s.reason}</p>
                          <div className="suggestion-cols">
                            {s.columns.map((c) => (
                              <span key={c} className="col-tag">{c}</span>
                            ))}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

    </div>
  );
}
