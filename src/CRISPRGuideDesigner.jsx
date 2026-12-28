import { useState } from 'react';
import { Scissors, Copy, Check, Dna } from 'lucide-react';
import './CRISPRGuideDesigner.css';

const DEFAULT_TARGETS = [
  { gene: 'BRCA1', sequence: 'ATGGATTTATCTGCTCTTCGCGTTGAAGAAGTACAAAATGTCATTAATGCTATGCAGAAAATCTTAGAGTGTCCCATCTGTCTGGAGTTGATCAAGGAACCTGTCTCCACAAAGTGTGACCACATATTTTGCAAATTTTGCATGCTGAAACTTCTCAACCAGAAGAAAGGGCCTTCACAGTGTCCTTTATGTAAGAATGA' },
  { gene: 'TP53', sequence: 'ATGGAGGAGCCGCAGTCAGATCCTAGCGTCGAGCCCCCTCTGAGTCAGGAAACATTTTCAGACCTATGGAAACTACTTCCTGAAAACAACGTTCTGTCCCCCTTGCCGTCCCAAGCAATGGATGATTTGATGCTGTCCCCGGACGATATTGAACAATGGTTCACTGAAGACCCAGGTCCAGATGAAGCTCCCAGAATGC' },
  { gene: 'EGFR', sequence: 'ATGCGACCCTCCGGGACGGCCGGGGCAGCGCTCCTGGCGCTGCTGGCTGCGCTCTGCCCGGCGAGTCGGGCTCTGGAGGAAAAGAAAGTTTGCCAAGGCACGAGTAACAAGCTCACGCAGTTGGGCACTTTTGAAGATCATTTTCTCAGCCTCCAGAGGATGTTCAATAACTGTGAGGTGGTCCTTGGGAATTTGGAA' }
];

function reverseComplement(str) {
  const map = { A: 'T', T: 'A', C: 'G', G: 'C' };
  return str.split('').reverse().map(b => map[b] || b).join('');
}

function classifyGcRange(gcContent) {
  if (gcContent >= 40 && gcContent <= 60) return 'Balanced GC (40-60%)';
  if (gcContent >= 30 && gcContent <= 70) return 'Moderate GC';
  return 'Extreme GC';
}

function calculateGuides(dnaSeq) {
  const seq = (dnaSeq || '').toUpperCase().replace(/[^ACGT]/g, '');
  const guides = [];

  for (let i = 0; i <= seq.length - 23; i += 1) {
    const pam = seq.substring(i + 20, i + 23);
    if (pam.endsWith('GG')) {
      const spacer = seq.substring(i, i + 20);
      const gcCount = (spacer.match(/[GC]/g) || []).length;
      const gcContent = Math.round((gcCount / 20) * 100);
      // Avoid picking overlapping guides immediately next to each other
      const tooClose = guides.some(g => Math.abs(g.position - (i + 1)) < 12);
      if (tooClose) continue;

      guides.push({
        position: i + 1,
        spacer,
        pam,
        gcContent,
        gcEstimateLabel: classifyGcRange(gcContent),
        oligoFwd: `5'-CACCG${spacer}-3'`,
        oligoRev: `5'-AAAC${reverseComplement(spacer)}C-3'`
      });
    }
    if (guides.length >= 6) break;
  }

  return guides;
}

export default function CRISPRGuideDesigner({ onTaskComplete } = {}) {
  const [selectedTarget, setSelectedTarget] = useState(DEFAULT_TARGETS[0]);
  const [targetSeq, setTargetSeq] = useState(DEFAULT_TARGETS[0].sequence);
  const [copiedIndex, setCopiedIndex] = useState(null);

  const guides = calculateGuides(targetSeq);

  const handleCopyOligo = (text, idx) => {
    navigator.clipboard.writeText(text);
    setCopiedIndex(idx);
    onTaskComplete?.('crispr');
    setTimeout(() => setCopiedIndex(null), 2000);
  };

  return (
    <div className="crispr-designer-container glass-card">
      <div className="crispr-header">
        <div className="header-title">
          <Scissors className="header-icon" size={24} />
          <div>
            <h3>CRISPR gRNA Spacer Finder</h3>
            <p className="subtitle">Scan DNA sequences for SpCas9 20nt + 5'-NGG-3' PAM sites and cloning oligos</p>
          </div>
        </div>
        <span className="version-badge"><Dna size={14} /> SpCas9 Scanner</span>
      </div>

      <div className="target-select-row">
        <span className="select-label">Sample Coding Excerpts:</span>
        <div className="target-buttons">
          {DEFAULT_TARGETS.map(t => (
            <button
              type="button"
              key={t.gene}
              className={`target-btn ${selectedTarget.gene === t.gene ? 'active' : ''}`}
              onClick={() => {
                setSelectedTarget(t);
                setTargetSeq(t.sequence);
              }}
            >
              {t.gene} Excerpt
            </button>
          ))}
        </div>
      </div>

      <div style={{ marginBottom: '16px' }}>
        <label htmlFor="crispr-dna-input" style={{ display: 'block', fontSize: '12px', color: 'var(--text-muted)', marginBottom: '6px' }}>
          Input DNA Sequence (A, C, G, T):
        </label>
        <textarea
          id="crispr-dna-input"
          value={targetSeq}
          onChange={(e) => setTargetSeq(e.target.value)}
          rows={3}
          style={{
            width: '100%',
            background: 'rgba(0, 0, 0, 0.3)',
            border: '1px solid var(--border-color)',
            borderRadius: '8px',
            color: 'var(--text-main)',
            padding: '10px 12px',
            fontFamily: 'monospace',
            fontSize: '12px',
            resize: 'vertical'
          }}
        />
        <p style={{ margin: '6px 0 0 0', fontSize: '11px', color: 'var(--text-muted)' }}>
          Note: GC range labels are simple GC-content heuristics only. Genome-wide off-target specificity requires alignment against a reference genome.
        </p>
      </div>

      {guides.length === 0 ? (
        <div className="guide-card glass-card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '24px' }}>
          No SpCas9 5'-NGG-3' PAM sites were found in the current sequence. Enter at least 23 bases containing a GG dinucleotide after base 21.
        </div>
      ) : (
        <div className="guides-results-grid">
          {guides.map((g, idx) => (
            <div key={`${g.position}-${g.spacer}`} className="guide-card glass-card">
              <div className="guide-card-header">
                <span className="guide-pos">gRNA Site #{idx + 1} (Pos: {g.position} bp)</span>
                <span className="score-pill">GC Estimate: {g.gcEstimateLabel}</span>
              </div>

              <div className="spacer-sequence-box">
                <div className="seq-line">
                  <span className="label">20nt Spacer:</span>
                  <span className="spacer-seq">{g.spacer}</span>
                  <span className="pam-seq"> [{g.pam}]</span>
                </div>
                <div className="gc-info">
                  <span>GC Content: {g.gcContent}% (heuristic only)</span>
                  <span>PAM: SpCas9 5'-NGG-3'</span>
                </div>
              </div>

              <div className="oligo-box">
                <span className="oligo-title">Cloning Oligo Pair (BsmBI / BbsI overhangs):</span>
                <div className="oligo-row">
                  <code>{g.oligoFwd}</code>
                  <button
                    type="button"
                    className="copy-oligo-btn"
                    onClick={() => handleCopyOligo(g.oligoFwd, idx)}
                    aria-label={`Copy forward oligo ${idx + 1}`}
                  >
                    {copiedIndex === idx ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
