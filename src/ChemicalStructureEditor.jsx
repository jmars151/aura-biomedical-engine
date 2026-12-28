import { useEffect, useRef, useState } from 'react';
import { Atom, Copy, Check, ShieldCheck, AlertTriangle, RefreshCw, Loader2 } from 'lucide-react';
import { fetchPubChemData } from './api';
import { evaluateLipinski } from './lib/digest';
import './ChemicalStructureEditor.css';

const PRESET_STRUCTURES = [
  { name: 'Meloxicam', smiles: 'CC1=CN=C(S1)NC(=O)C2=C(C3=CC=CC=C3S(=O)(=O)N2C)O', mw: 351.4, logp: 3.42, hbd: 1, hba: 4 },
  { name: 'Aspirin', smiles: 'CC(=O)OC1=CC=CC=C1C(=O)O', mw: 180.16, logp: 1.19, hbd: 1, hba: 3 },
  { name: 'Ibuprofen', smiles: 'CC(C)CC1=CC=C(C=C1)C(C)C(=O)O', mw: 206.28, logp: 3.5, hbd: 1, hba: 2 },
  { name: 'Imatinib', smiles: 'CC1=C(C=C(C=C1)NC(=O)C2=CC=C(C=C2)CN3CCN(CC3)C)NC4=NC=CC(=N4)C5=CN=CC=C5', mw: 493.6, logp: 4.5, hbd: 2, hba: 7 },
  { name: 'Caffeine', smiles: 'CN1C=NC2=C1C(=O)N(C(=O)N2C)C', mw: 194.19, logp: -0.07, hbd: 0, hba: 4 }
];

export default function ChemicalStructureEditor({ onTaskComplete } = {}) {
  const onTaskCompleteRef = useRef(onTaskComplete);
  useEffect(() => {
    onTaskCompleteRef.current = onTaskComplete;
  }, [onTaskComplete]);
  const [selectedPreset, setSelectedPreset] = useState(PRESET_STRUCTURES[0]);
  const [smiles, setSmiles] = useState(PRESET_STRUCTURES[0].smiles);
  const [descriptors, setDescriptors] = useState({
    weight: PRESET_STRUCTURES[0].mw,
    logP: PRESET_STRUCTURES[0].logp,
    donors: PRESET_STRUCTURES[0].hbd,
    acceptors: PRESET_STRUCTURES[0].hba,
    source: 'Preset reference'
  });
  const [loadingDescriptors, setLoadingDescriptors] = useState(false);
  const [imageError, setImageError] = useState(false);
  const [copied, setCopied] = useState(false);

  const handlePresetChange = (preset) => {
    setSelectedPreset(preset);
    setSmiles(preset.smiles);
    setImageError(false);
    setDescriptors({
      weight: preset.mw,
      logP: preset.logp,
      donors: preset.hbd,
      acceptors: preset.hba,
      source: 'Preset reference'
    });
  };

  useEffect(() => {
    let cancelled = false;
    const trimmed = smiles.trim();
    const matchingPreset = PRESET_STRUCTURES.find(p => p.smiles === trimmed);

    if (matchingPreset) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setImageError(false);
        setDescriptors({
          weight: matchingPreset.mw,
          logP: matchingPreset.logp,
          donors: matchingPreset.hbd,
          acceptors: matchingPreset.hba,
          source: 'Preset reference'
        });
        setLoadingDescriptors(false);
      });
      return () => {
        cancelled = true;
      };
    }

    if (!trimmed) {
      Promise.resolve().then(() => {
        if (cancelled) return;
        setImageError(false);
        setDescriptors(null);
        setLoadingDescriptors(false);
      });
      return () => {
        cancelled = true;
      };
    }

    const timer = setTimeout(async () => {
      if (cancelled) return;
      setImageError(false);
      setLoadingDescriptors(true);
      const data = await fetchPubChemData(trimmed);
      if (cancelled) return;
      if (data && data.weight !== null) {
        setDescriptors({
          weight: data.weight,
          logP: data.logP,
          donors: data.donors,
          acceptors: data.acceptors,
          source: 'PubChem live'
        });
        onTaskCompleteRef.current?.('editor');
      } else {
        setDescriptors(null);
      }
      setLoadingDescriptors(false);
    }, 550);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [smiles]);

  const handleCopy = () => {
    navigator.clipboard.writeText(smiles);
    setCopied(true);
    onTaskComplete?.('editor');
    setTimeout(() => setCopied(false), 2000);
  };

  const addGroup = (groupSmiles) => {
    setSmiles(prev => prev + groupSmiles);
  };

  const lipinski = descriptors ? evaluateLipinski(descriptors) : null;

  return (
    <div className="structure-editor-container glass-card">
      <div className="editor-header">
        <div className="header-title">
          <Atom className="header-icon" size={24} />
          <div>
            <h3>Interactive 2D Chemical Structure & SMILES Canvas</h3>
            <p className="subtitle">Inspect SMILES strings, PubChem 2D depictions, and computed Lipinski criteria</p>
          </div>
        </div>
        <span className="version-badge"><Atom size={14} /> SMILES Workbench</span>
      </div>

      <div className="preset-selector-bar">
        <span className="preset-label">Preset Lead Compounds:</span>
        <div className="preset-buttons">
          {PRESET_STRUCTURES.map((p) => (
            <button
              type="button"
              key={p.name}
              className={`preset-btn ${selectedPreset.name === p.name && smiles === p.smiles ? 'active' : ''}`}
              onClick={() => handlePresetChange(p)}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className="editor-grid">
        <div className="canvas-wrapper glass-card">
          <div className="canvas-header">
            <span>2D Molecular Structure Depiction</span>
            <button type="button" className="reset-btn" onClick={() => handlePresetChange(selectedPreset)}>
              <RefreshCw size={14} /> Reset
            </button>
          </div>

          <div className="molecular-canvas-box">
            {smiles.trim() && !imageError ? (
              <img
                src={`https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encodeURIComponent(smiles.trim())}/record/SVG`}
                alt={`2D chemical structure for ${selectedPreset.name}`}
                style={{ maxWidth: '100%', maxHeight: '200px', background: '#ffffff', borderRadius: '8px', padding: '8px', objectFit: 'contain' }}
                onError={() => setImageError(true)}
              />
            ) : (
              <div style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '12px', padding: '16px' }}>
                <p style={{ margin: '0 0 6px 0' }}>2D PubChem depiction is unavailable for this SMILES or while offline.</p>
                <p style={{ margin: 0, fontSize: '11px', opacity: 0.8 }}>Edit or reset to a valid SMILES string to request a PubChem structure.</p>
              </div>
            )}
          </div>

          <div className="functional-groups-bar">
            <span className="groups-title">Append SMILES Fragment:</span>
            <div className="groups-list">
              {['(OH)', '(COOH)', '(NH2)', '(CF3)', '(OCH3)'].map((g) => (
                <button type="button" key={g} className="group-btn" onClick={() => addGroup(g)}>
                  + {g}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="smiles-panel glass-card">
          <div className="smiles-header">
            <span>SMILES String Notation</span>
            <button type="button" className="copy-smiles-btn" onClick={handleCopy}>
              {copied ? <Check size={14} color="#10b981" /> : <Copy size={14} />}
              {copied ? 'Copied' : 'Copy SMILES'}
            </button>
          </div>

          <textarea
            className="smiles-textarea"
            value={smiles}
            onChange={(e) => setSmiles(e.target.value)}
            rows={3}
          />

          {loadingDescriptors ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12px', color: 'var(--text-muted)', padding: '12px 0' }}>
              <Loader2 className="animate-spin" size={16} />
              <span>Looking up descriptors from PubChem...</span>
            </div>
          ) : (
            <>
              <div className="descriptors-grid">
                <div className="descriptor-card">
                  <span className="d-label">Mol. Weight</span>
                  <span className="d-value">
                    {descriptors && descriptors.weight !== null ? `${descriptors.weight.toFixed(2)} Da` : 'Not available'}
                  </span>
                </div>
                <div className="descriptor-card">
                  <span className="d-label">LogP (XLogP)</span>
                  <span className="d-value">
                    {descriptors && descriptors.logP !== null ? descriptors.logP.toFixed(2) : 'Not available'}
                  </span>
                </div>
                <div className="descriptor-card">
                  <span className="d-label">H-Donors</span>
                  <span className="d-value">
                    {descriptors && descriptors.donors !== null ? `${descriptors.donors} / 5` : 'Not available'}
                  </span>
                </div>
                <div className="descriptor-card">
                  <span className="d-label">H-Acceptors</span>
                  <span className="d-value">
                    {descriptors && descriptors.acceptors !== null ? `${descriptors.acceptors} / 10` : 'Not available'}
                  </span>
                </div>
              </div>

              {lipinski && lipinski.evaluatedCount > 0 ? (
                <div
                  className="lipinski-status-box"
                  style={{
                    background: lipinski.allPassed ? 'rgba(16, 185, 129, 0.1)' : 'rgba(245, 158, 11, 0.1)',
                    borderColor: lipinski.allPassed ? 'rgba(16, 185, 129, 0.3)' : 'rgba(245, 158, 11, 0.35)'
                  }}
                >
                  {lipinski.allPassed ? (
                    <ShieldCheck size={18} color="#10b981" />
                  ) : (
                    <AlertTriangle size={18} color="#f59e0b" />
                  )}
                  <div>
                    <strong style={{ color: lipinski.allPassed ? '#10b981' : '#f59e0b' }}>
                      Lipinski Rule of Five: {lipinski.allPassed ? 'PASS' : 'PARTIAL / FAIL'} ({lipinski.passedCount}/{lipinski.evaluatedCount})
                    </strong>
                    <p>
                      Computed from the displayed descriptors ({descriptors.source}). Rule of Five is a screening filter and does not establish clinical oral bioavailability.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="lipinski-status-box" style={{ background: 'rgba(148, 163, 184, 0.08)', borderColor: 'var(--border-color)' }}>
                  <AlertTriangle size={18} color="var(--text-muted)" />
                  <div>
                    <strong style={{ color: 'var(--text-main)' }}>Lipinski Rule of Five: Not available</strong>
                    <p>PubChem descriptors could not be resolved for the edited SMILES string.</p>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
