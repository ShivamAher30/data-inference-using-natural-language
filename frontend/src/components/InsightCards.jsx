import React from 'react';
import { AlertTriangle, TrendingUp, TrendingDown, Link, BarChart3, Target, RefreshCw } from 'lucide-react';

const SEVERITY_STYLES = {
  warning: { bg: 'rgba(251, 191, 36, 0.08)', border: 'rgba(251, 191, 36, 0.2)', color: 'var(--color-warning)' },
  info: { bg: 'rgba(33, 100, 88, 0.06)', border: 'rgba(33, 100, 88, 0.15)', color: 'var(--accent)' },
  error: { bg: 'rgba(248, 113, 113, 0.08)', border: 'rgba(248, 113, 113, 0.2)', color: 'var(--color-error)' },
};

const TYPE_ICONS = {
  data_quality: AlertTriangle,
  distribution: BarChart3,
  anomaly: Target,
  correlation: Link,
  trend: TrendingUp,
};

export default function InsightCards({ insights, onInsightClick }) {
  if (!insights || insights.length === 0) return null;

  return (
    <div className="insight-cards-grid">
      {insights.map((insight, i) => {
        const style = SEVERITY_STYLES[insight.severity] || SEVERITY_STYLES.info;
        const Icon = TYPE_ICONS[insight.type] || BarChart3;

        return (
          <button
            key={i}
            className="insight-card"
            style={{
              background: style.bg,
              borderColor: style.border,
            }}
            onClick={() => onInsightClick?.(insight)}
          >
            <div className="insight-card-icon" style={{ color: style.color }}>
              <Icon size={17}/>
            </div>
            <p className="insight-card-text">{insight.text}</p>
            <span
              className="insight-type-badge"
              style={{ color: style.color, background: `color-mix(in srgb, ${style.color} 10%, transparent)` }}
            >
              {insight.type.replace('_', ' ')}
            </span>
          </button>
        );
      })}
    </div>
  );
}
