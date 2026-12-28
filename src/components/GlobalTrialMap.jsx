import { useState } from 'react';
import { Loader2, Globe } from 'lucide-react';

export default function GlobalTrialMap({ trialDistribution, loading = false, onOpenExplorer }) {
  const [activeRegion, setActiveRegion] = useState(null);

  if (loading) {
    return (
      <div className="trial-map-empty">
        <Loader2 className="animate-spin" size={26} style={{ color: 'var(--accent-primary)' }} />
        <p>Loading recent ClinicalTrials.gov regional data...</p>
      </div>
    );
  }

  const regions = trialDistribution?.regions || [];
  const hasData = trialDistribution && trialDistribution.available && regions.length > 0;

  if (!hasData) {
    return (
      <div className="trial-map-empty">
        <Globe size={28} style={{ color: 'var(--text-muted)', opacity: 0.7 }} />
        <p>ClinicalTrials.gov regional distribution is currently unavailable.</p>
        <span style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          Connect to the internet or open the Trials view to retry.
        </span>
      </div>
    );
  }

  return (
    <div className="dashboard-trial-map" onClick={onOpenExplorer} role={onOpenExplorer ? 'button' : undefined} tabIndex={onOpenExplorer ? 0 : undefined} onKeyDown={(e) => {
      if (onOpenExplorer && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        onOpenExplorer();
      }
    }}>
      <div className="dashboard-map-svg-wrap">
        <svg viewBox="0 0 600 320" className="dashboard-world-svg" aria-label="Global clinical trial distribution map">
          <defs>
            <linearGradient id="auraRegionActive" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="rgba(139, 92, 246, 0.55)" />
              <stop offset="100%" stopColor="rgba(6, 182, 212, 0.55)" />
            </linearGradient>
          </defs>

          <g
            className={`map-region ${activeRegion === 'North America' ? 'active' : ''}`}
            onMouseEnter={() => setActiveRegion('North America')}
            onMouseLeave={() => setActiveRegion(null)}
          >
            <path d="M 40 35 L 160 25 L 190 65 L 140 130 L 90 135 L 50 105 Z" />
            <path d="M 175 12 L 210 10 L 220 32 L 195 50 Z" />
          </g>

          <g
            className={`map-region ${activeRegion === 'South America' ? 'active' : ''}`}
            onMouseEnter={() => setActiveRegion('South America')}
            onMouseLeave={() => setActiveRegion(null)}
          >
            <path d="M 120 145 L 160 145 L 180 195 L 150 285 L 125 280 L 110 195 Z" />
          </g>

          <g
            className={`map-region ${activeRegion === 'Europe' ? 'active' : ''}`}
            onMouseEnter={() => setActiveRegion('Europe')}
            onMouseLeave={() => setActiveRegion(null)}
          >
            <path d="M 230 45 L 300 40 L 320 95 L 240 115 Z" />
          </g>

          <g
            className={`map-region ${activeRegion === 'East Asia' ? 'active' : ''}`}
            onMouseEnter={() => setActiveRegion('East Asia')}
            onMouseLeave={() => setActiveRegion(null)}
          >
            <path d="M 330 45 L 460 45 L 480 115 L 450 195 L 360 195 L 330 105 Z" />
          </g>

          <g
            className={`map-region ${activeRegion === 'Rest of World' ? 'active' : ''}`}
            onMouseEnter={() => setActiveRegion('Rest of World')}
            onMouseLeave={() => setActiveRegion(null)}
          >
            <path d="M 230 125 L 290 125 L 315 185 L 290 265 L 250 255 L 220 175 Z" />
            <path d="M 430 215 L 500 215 L 510 265 L 450 275 Z" />
            <path d="M 300 105 L 350 105 L 360 175 L 310 175 Z" />
          </g>
        </svg>
      </div>

      <div className="dashboard-map-bars">
        {regions.map((reg) => (
          <div
            key={reg.label}
            className={`dashboard-region-row ${activeRegion === reg.label ? 'active' : ''}`}
            onMouseEnter={() => setActiveRegion(reg.label)}
            onMouseLeave={() => setActiveRegion(null)}
          >
            <div className="dashboard-region-meta">
              <span>{reg.label}</span>
              <span>{reg.value}</span>
            </div>
            <div className="dashboard-region-track">
              <div className="dashboard-region-fill" style={{ width: reg.fill }} />
            </div>
          </div>
        ))}
        <p className="dashboard-map-caption">
          Sampled from the latest {trialDistribution.sampleSize} ClinicalTrials.gov records. Click to open full explorer.
        </p>
      </div>
    </div>
  );
}
