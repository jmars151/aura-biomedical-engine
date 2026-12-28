import { BarChart3 } from 'lucide-react';
import './MultiOmicsExpression.css';

export default function MultiOmicsExpression({ gtexData = [] }) {
  return (
    <div className="omics-container glass-card">
      <div className="omics-header">
        <div className="header-title">
          <BarChart3 className="header-icon" size={24} />
          <div>
            <h3>Tissue Expression Summary</h3>
            <p className="subtitle">Median GTEx v8 baseline expression (TPM) across available human tissues</p>
          </div>
        </div>
        <span className="version-badge"><BarChart3 size={14} /> GTEx v8</span>
      </div>

      {gtexData.length === 0 ? (
        <p style={{ color: 'var(--text-muted)', fontSize: '13px', margin: 0 }}>
          No GTEx tissue expression records are available for this target.
        </p>
      ) : (
        <div className="table-responsive">
          <table className="omics-table">
            <thead>
              <tr>
                <th>Tissue / Organ Site</th>
                <th>GTEx Median (TPM)</th>
              </tr>
            </thead>
            <tbody>
              {gtexData.map((row, idx) => (
                <tr key={idx}>
                  <td className="tissue-name">{row.tissue}</td>
                  <td>{row.tpm.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
