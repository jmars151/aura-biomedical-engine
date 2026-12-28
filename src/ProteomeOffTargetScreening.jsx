import { useEffect, useState } from 'react';
import { Activity, Loader2, Database } from 'lucide-react';
import { fetchChEMBLOffTargetPanel } from './api';
import './ProteomeOffTargetScreening.css';

export default function ProteomeOffTargetScreening({ chemblId = '', drugName = '' }) {
  const [panelData, setPanelData] = useState([]);
  const [loading, setLoading] = useState(Boolean(chemblId));

  useEffect(() => {
    let cancelled = false;

    const loadPanel = async () => {
      await Promise.resolve();
      if (cancelled) return;
      if (!chemblId || !String(chemblId).toUpperCase().startsWith('CHEMBL')) {
        setPanelData([]);
        setLoading(false);
        return;
      }

      setLoading(true);
      const results = await fetchChEMBLOffTargetPanel(chemblId);
      if (!cancelled) {
        setPanelData(results);
        setLoading(false);
      }
    };

    loadPanel();
    return () => {
      cancelled = true;
    };
  }, [chemblId]);

  return (
    <div className="offtarget-container glass-card">
      <div className="offtarget-header">
        <div className="header-title">
          <Activity className="header-icon" size={24} />
          <div>
            <h3>ChEMBL Safety Off-Target Bioactivity</h3>
            <p className="subtitle">
              Queried ChEMBL assay measurements against hERG, CYP3A4, CYP2D6, COX-1, and EGFR
              {drugName ? ` for ${drugName}` : ''}
            </p>
          </div>
        </div>
        <span className="version-badge"><Database size={14} /> ChEMBL Assays</span>
      </div>

      {loading ? (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', padding: '24px', color: 'var(--text-muted)', fontSize: '13px' }}>
          <Loader2 className="animate-spin" size={18} />
          <span>Checking ChEMBL safety off-target assays...</span>
        </div>
      ) : panelData.length === 0 ? (
        <div className="offtarget-card glass-card" style={{ textAlign: 'center', padding: '20px', color: 'var(--text-muted)' }}>
          <p className="note-text" style={{ margin: 0 }}>
            No ChEMBL bioactivity records were found for this compound across the queried safety targets (hERG, CYP3A4, CYP2D6, COX-1, EGFR).
          </p>
        </div>
      ) : (
        <div className="offtarget-grid">
          {panelData.map((item) => (
            <div key={item.targetId} className="offtarget-card glass-card">
              <div className="card-header">
                <div>
                  <h4 className="target-title">{item.target}</h4>
                  <span className="gene-tag">Gene: {item.gene} | {item.targetId}</span>
                </div>
                <span className="risk-badge" style={{ backgroundColor: 'rgba(6, 182, 212, 0.14)', color: '#06b6d4', borderColor: 'rgba(6, 182, 212, 0.35)' }}>
                  {item.assayCount} assay{item.assayCount === 1 ? '' : 's'}
                </span>
              </div>

              <div className="affinity-box">
                <span className="aff-label">Reported {item.standardType}:</span>
                <span className="aff-val">{item.relation} {item.value} {item.units}</span>
              </div>

              <p className="note-text">
                Directly reported in ChEMBL bioactivity records for {chemblId}.
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
