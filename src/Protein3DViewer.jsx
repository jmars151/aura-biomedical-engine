import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Layers, Eye, Atom, RotateCcw, MapPin, Cpu } from 'lucide-react';
import { isLowPowerDevice, prefersReducedMotion } from './lib/motion';

let threeDmolLoader = null;

async function load3Dmol() {
  if (typeof window !== 'undefined' && window.$3Dmol?.createViewer) {
    return window.$3Dmol;
  }
  if (!threeDmolLoader) {
    threeDmolLoader = import('3dmol/build/3Dmol.es6-min.js').then((mod) => {
      const lib = mod?.createViewer ? mod : (mod?.default || mod);
      if (typeof window !== 'undefined' && lib?.createViewer && !window.$3Dmol) {
        window.$3Dmol = lib;
      }
      return lib;
    });
  }
  return threeDmolLoader;
}

const INTERESTING_FEATURE_TYPES = new Set([
  'Domain',
  'Active site',
  'Binding site',
  'Region',
  'Motif',
  'Zinc finger',
  'DNA binding',
  'Repeat',
  'Transmembrane',
  'Topological domain',
  'Disulfide bond',
]);

function plddtColor(atom) {
  if (atom.b < 50) return '#FF7D45';
  if (atom.b < 70) return '#FFDB1A';
  if (atom.b < 90) return '#65CBFF';
  return '#0053D6';
}

function plddtBandLabel(score) {
  if (typeof score !== 'number' || Number.isNaN(score)) return null;
  if (score >= 90) return 'Very high confidence (>90)';
  if (score >= 70) return 'Confident (70-90)';
  if (score >= 50) return 'Low confidence (50-70)';
  return 'Very low confidence (<50)';
}

const Protein3DViewer = ({ uniprotId, onStructureLoaded }) => {
  const containerRef = useRef(null);
  const viewerRef = useRef(null);
  const threeDmolRef = useRef(null);
  const primaryModelRef = useRef(null);
  const surfaceRef = useRef(null);
  const onStructureLoadedRef = useRef(onStructureLoaded);
  const uniprotIdRef = useRef(uniprotId);
  useEffect(() => {
    onStructureLoadedRef.current = onStructureLoaded;
    uniprotIdRef.current = uniprotId;
  }, [onStructureLoaded, uniprotId]);

  const [structuresList, setStructuresList] = useState([]);
  const [selectedStructureId, setSelectedStructureId] = useState('AlphaFold');
  const [structureDetails, setStructureDetails] = useState(null);
  const [overlayEnabled, setOverlayEnabled] = useState(false);
  const [overlayStructureId, setOverlayStructureId] = useState('');

  const [viewMode, setViewMode] = useState('ribbon'); // 'ribbon' | 'surface' | 'atom'
  const [alphaFoldColoring, setAlphaFoldColoring] = useState(true);
  const viewModeRef = useRef(viewMode);
  const alphaFoldColoringRef = useRef(alphaFoldColoring);
  useEffect(() => {
    viewModeRef.current = viewMode;
    alphaFoldColoringRef.current = alphaFoldColoring;
  }, [viewMode, alphaFoldColoring]);
  const [liteMode, setLiteMode] = useState(() => isLowPowerDevice());
  const [uniprotFeatures, setUniprotFeatures] = useState([]);
  const [selectedRegion, setSelectedRegion] = useState(null);

  const [loadingList, setLoadingList] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const reducedMotion = useMemo(() => prefersReducedMotion(), []);

  // 1. Fetch conformers list (AlphaFold + PDB cross references) and real UniProt feature annotations
  useEffect(() => {
    let active = true;

    const fetchList = async () => {
      await Promise.resolve();
      if (!active) return;
      setLoadingList(true);
      setError('');
      setSelectedRegion(null);
      setUniprotFeatures([]);
      try {
        const list = [];

        // AlphaFold structure metadata
        try {
          const afRes = await fetch(`https://alphafold.ebi.ac.uk/api/prediction/${encodeURIComponent(uniprotId)}`);
          if (afRes.ok) {
            const afData = await afRes.json();
            if (Array.isArray(afData) && afData.length > 0 && afData[0].pdbUrl) {
              const afInfo = afData[0];
              list.push({
                type: 'AlphaFold',
                id: 'AlphaFold',
                entryId: afInfo.entryId,
                pdbUrl: afInfo.pdbUrl,
                uniprotStart: afInfo.uniprotStart,
                uniprotEnd: afInfo.uniprotEnd,
                seqLength: afInfo.uniprotSequence?.length || 0,
                method: 'Predicted (AlphaFold)',
                resolution: 'N/A',
                chains: 'A'
              });
            }
          }
        } catch (afErr) {
          console.warn('[Protein3DViewer] AlphaFold prediction metadata fetch failed:', afErr);
        }

        // UniProt entry for PDB cross-references AND real domain/site feature annotations
        try {
          const upRes = await fetch(`https://rest.uniprot.org/uniprotkb/${encodeURIComponent(uniprotId)}.json`);
          if (upRes.ok) {
            const upData = await upRes.json();
            const crossRefs = upData.uniProtKBCrossReferences || [];
            const pdbs = crossRefs.filter(r => r.database === 'PDB');

            pdbs.forEach(item => {
              const method = item.properties?.find(p => p.key === 'Method')?.value || 'N/A';
              const resolution = item.properties?.find(p => p.key === 'Resolution')?.value || 'N/A';
              const chains = item.properties?.find(p => p.key === 'Chains')?.value || 'N/A';

              list.push({
                type: 'PDB',
                id: item.id,
                entryId: item.id,
                pdbUrl: `https://files.rcsb.org/download/${item.id}.pdb`,
                uniprotStart: '',
                uniprotEnd: '',
                seqLength: 0,
                method,
                resolution,
                chains
              });
            });

            const parsedFeatures = (upData.features || [])
              .filter(
                f =>
                  INTERESTING_FEATURE_TYPES.has(f.type) &&
                  f.location?.start?.value &&
                  f.location?.end?.value
              )
              .map(f => ({
                type: f.type,
                description: f.description || f.type,
                start: Number(f.location.start.value),
                end: Number(f.location.end.value),
              }));

            if (active) {
              setUniprotFeatures(parsedFeatures);
            }
          }
        } catch (upErr) {
          console.warn('[Protein3DViewer] UniProt metadata fetch failed:', upErr);
        }

        if (!active) return;

        if (list.length === 0) {
          throw new Error(`No 3D structures (AlphaFold or PDB) were found for ${uniprotId}.`);
        }

        setStructuresList(list);
        const defaultStruct = list.find(s => s.type === 'AlphaFold') || list[0];
        setSelectedStructureId(defaultStruct.id);
        setStructureDetails(defaultStruct);
        if (list.length > 1) {
          const secondStruct = list.find(s => s.id !== defaultStruct.id) || list[1];
          setOverlayStructureId(secondStruct.id);
        }
        setLoadingList(false);
      } catch (err) {
        if (active) {
          setError(err.message || 'Failed to retrieve 3D structure records.');
          setLoadingList(false);
          setLoading(false);
        }
      }
    };

    fetchList();
    return () => {
      active = false;
    };
  }, [uniprotId]);

  const applyVisualizationStyle = useCallback(
    (viewer, model, struct, mode, useAlphaFoldColor, regionHighlight, isLite) => {
      if (!viewer || !model || !struct) return;

      // Clear any previous surface
      try {
        viewer.removeAllSurfaces();
        surfaceRef.current = null;
      } catch {
        // ignore if no surfaces
      }

      const usePlddt = struct.type === 'AlphaFold' && useAlphaFoldColor;
      const colorSpec = usePlddt ? { colorfunc: plddtColor } : { color: 'spectrum' };

      if (mode === 'ribbon') {
        model.setStyle({}, {
          cartoon: {
            ...colorSpec,
            thickness: isLite ? 0.35 : 0.45,
            arrows: true,
          },
        });
      } else if (mode === 'surface') {
        model.setStyle({}, {
          cartoon: {
            ...colorSpec,
            opacity: 0.75,
          },
        });
        try {
          const lib = threeDmolRef.current || (typeof window !== 'undefined' ? window.$3Dmol : null);
          const surfType =
            lib?.SurfaceType?.SES ??
            lib?.SurfaceType?.VDW ??
            1;
          surfaceRef.current = viewer.addSurface(
            isLite ? (lib?.SurfaceType?.VDW ?? 1) : surfType,
            {
              opacity: isLite ? 0.45 : 0.58,
              color: usePlddt ? undefined : '#38bdf8',
              colorfunc: usePlddt ? plddtColor : undefined,
            },
            { model: 0 }
          );
        } catch (surfErr) {
          console.warn('[Protein3DViewer] Surface rendering skipped:', surfErr);
        }
      } else {
        // Atom view
        if (isLite) {
          model.setStyle({}, {
            stick: {
              radius: 0.16,
              ...(usePlddt ? { colorfunc: plddtColor } : { colorscheme: 'Jmol' }),
            },
          });
        } else {
          model.setStyle({}, {
            stick: {
              radius: 0.14,
              ...(usePlddt ? { colorfunc: plddtColor } : { colorscheme: 'Jmol' }),
            },
            sphere: {
              scale: 0.24,
              ...(usePlddt ? { colorfunc: plddtColor } : { colorscheme: 'Jmol' }),
            },
          });
        }
      }

      // Highlight selected residue or UniProt region if any
      if (regionHighlight) {
        const resiSel =
          regionHighlight.start && regionHighlight.end && regionHighlight.end >= regionHighlight.start
            ? { resi: `${regionHighlight.start}-${regionHighlight.end}` }
            : regionHighlight.resi
              ? { resi: regionHighlight.resi }
              : null;

        if (resiSel) {
          model.setStyle(resiSel, {
            cartoon: { color: '#fbbf24', thickness: 0.65 },
            stick: { color: '#22d3ee', radius: 0.22 },
          });
        }
      }

      viewer.render();
    },
    []
  );

  // 2. Load and render selected structure + overlay
  useEffect(() => {
    if (!structureDetails) return;

    let active = true;
    let resizeObserver = null;

    const loadStructure = async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true);
      setError('');
      setSelectedRegion(null);
      try {
        const pdbRes = await fetch(structureDetails.pdbUrl);
        if (!pdbRes.ok) {
          throw new Error(`Failed to download coordinate file for ${structureDetails.id}.`);
        }
        const pdbText = await pdbRes.text();
        if (!active) return;

        let overlayPdbText = null;
        if (overlayEnabled && overlayStructureId) {
          const overlayStruct = structuresList.find(s => s.id === overlayStructureId);
          if (overlayStruct && overlayStruct.pdbUrl) {
            try {
              const oRes = await fetch(overlayStruct.pdbUrl);
              if (oRes.ok) {
                overlayPdbText = await oRes.text();
              }
            } catch (oErr) {
              console.warn('[Protein3DViewer] Overlay fetch failed:', oErr);
            }
          }
        }

        const $3Dmol = await load3Dmol();
        if (!active) return;

        if (!$3Dmol || typeof $3Dmol.createViewer !== 'function') {
          throw new Error('3Dmol.js viewer library could not be initialized.');
        }
        threeDmolRef.current = $3Dmol;

        if (!containerRef.current) return;
        containerRef.current.innerHTML = '';

        const viewer = $3Dmol.createViewer(containerRef.current, {
          defaultcolors: $3Dmol.elementColors?.rasmol || $3Dmol.rasmolElementColors,
          backgroundColor: 'black',
          backgroundAlpha: 0,
          antialias: !liteMode,
        });
        viewerRef.current = viewer;

        const m1 = viewer.addModel(pdbText, 'pdb');
        primaryModelRef.current = m1;

        if (overlayPdbText) {
          const m2 = viewer.addModel(overlayPdbText, 'pdb');
          m2.setStyle({}, { cartoon: { color: '#ec4899', opacity: 0.8 } });
        }

        // Apply initial style
        applyVisualizationStyle(
          viewer,
          m1,
          structureDetails,
          viewModeRef.current,
          alphaFoldColoringRef.current,
          null,
          liteMode
        );

        // Make atoms clickable for real UniProt region inspection
        viewer.setClickable({}, true, (atom) => {
          if (!atom) return;
          const resi = Number(atom.resi);
          const matchingFeatures = uniprotFeatures.filter(
            f => resi >= f.start && resi <= f.end
          );
          const primaryFeature = matchingFeatures[0] || null;
          const highlight = {
            resi,
            resn: atom.resn || 'RES',
            chain: atom.chain || 'A',
            plddt: structureDetails.type === 'AlphaFold' && typeof atom.b === 'number' ? atom.b : null,
            start: primaryFeature ? primaryFeature.start : resi,
            end: primaryFeature ? primaryFeature.end : resi,
            features: matchingFeatures,
          };
          setSelectedRegion(highlight);
        });

        // Fit cleanly and run smooth camera glide-in (or instant snap when prefers-reduced-motion)
        const fitViewer = () => {
          if (!viewerRef.current) return;
          try {
            viewerRef.current.resize();
            if (reducedMotion) {
              viewerRef.current.zoomTo({}, 0);
            } else {
              // Start pulled back slightly, then glide smoothly into focus
              viewerRef.current.zoomTo({}, 0);
              viewerRef.current.zoom(0.68, 0);
              viewerRef.current.rotate(18, 'y', 0);
              viewerRef.current.zoomTo({}, liteMode ? 450 : 900);
            }
            viewerRef.current.render();
          } catch (fitErr) {
            console.warn('[Protein3DViewer] Resize/glide error:', fitErr);
          }
        };

        requestAnimationFrame(fitViewer);

        if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
          resizeObserver = new ResizeObserver(() => {
            if (!viewerRef.current) return;
            try {
              viewerRef.current.resize();
              viewerRef.current.render();
            } catch {
              // ignore resize errors during teardown
            }
          });
          resizeObserver.observe(containerRef.current);
        }

        setLoading(false);
        onStructureLoadedRef.current?.(`${uniprotIdRef.current}:${structureDetails.id}`);
      } catch (err) {
        if (active) {
          console.error('[Protein3DViewer] Error rendering structure:', err);
          setError(err.message || 'Unable to load 3D protein structure.');
          setLoading(false);
        }
      }
    };

    loadStructure();

    return () => {
      active = false;
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      if (viewerRef.current) {
        try {
          viewerRef.current.clear();
        } catch {
          // ignore cleanup errors
        }
        viewerRef.current = null;
        primaryModelRef.current = null;
      }
    };
  }, [structureDetails, overlayEnabled, overlayStructureId, structuresList, liteMode, reducedMotion, uniprotFeatures, applyVisualizationStyle]);

  // 3. Re-apply representation style / coloring / region highlight without re-downloading PDB
  useEffect(() => {
    if (!viewerRef.current || !primaryModelRef.current || !structureDetails) return;
    applyVisualizationStyle(
      viewerRef.current,
      primaryModelRef.current,
      structureDetails,
      viewMode,
      alphaFoldColoring,
      selectedRegion,
      liteMode
    );
  }, [viewMode, alphaFoldColoring, selectedRegion, structureDetails, liteMode, applyVisualizationStyle]);

  const handleStructureChange = (id) => {
    const matched = structuresList.find(s => s.id === id);
    if (matched) {
      setSelectedStructureId(id);
      setStructureDetails(matched);
    }
  };

  const handleSelectFeaturePill = (feature) => {
    const nextRegion = {
      resi: feature.start,
      resn: null,
      chain: 'A',
      plddt: null,
      start: feature.start,
      end: feature.end,
      features: [feature],
    };
    setSelectedRegion(nextRegion);
    if (viewerRef.current) {
      try {
        viewerRef.current.zoomTo(
          { resi: `${feature.start}-${feature.end}` },
          reducedMotion ? 0 : 450
        );
        viewerRef.current.render();
      } catch {
        // ignore zoom errors
      }
    }
  };

  const handleResetView = () => {
    setSelectedRegion(null);
    if (viewerRef.current) {
      try {
        viewerRef.current.resize();
        viewerRef.current.zoomTo({}, reducedMotion ? 0 : 450);
        viewerRef.current.render();
      } catch {
        // ignore
      }
    }
  };

  const quickFeatures = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const f of uniprotFeatures) {
      const key = `${f.type}:${f.description}:${f.start}-${f.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(f);
      if (list.length >= 6) break;
    }
    return list;
  }, [uniprotFeatures]);

  return (
    <div className="protein-3d-wrapper">
      {/* Top Conformer & Mode Toolbar */}
      <div className="protein-3d-header glass-card">
        <div className="protein-3d-controls-row">
          <div className="protein-3d-mode-group" role="group" aria-label="3D representation mode">
            <button
              type="button"
              className={`viewer-mode-btn ${viewMode === 'ribbon' ? 'active' : ''}`}
              onClick={() => setViewMode('ribbon')}
            >
              <Layers size={15} />
              <span>Ribbon</span>
            </button>
            <button
              type="button"
              className={`viewer-mode-btn ${viewMode === 'surface' ? 'active' : ''}`}
              onClick={() => setViewMode('surface')}
            >
              <Eye size={15} />
              <span>Surface</span>
            </button>
            <button
              type="button"
              className={`viewer-mode-btn ${viewMode === 'atom' ? 'active' : ''}`}
              onClick={() => setViewMode('atom')}
            >
              <Atom size={15} />
              <span>Atom</span>
            </button>
          </div>

          <div className="protein-3d-utility-group">
            {structureDetails?.type === 'AlphaFold' && (
              <button
                type="button"
                className={`viewer-chip-btn ${alphaFoldColoring ? 'active' : ''}`}
                onClick={() => setAlphaFoldColoring(v => !v)}
              >
                {alphaFoldColoring ? 'pLDDT Colors: On' : 'Spectrum Colors'}
              </button>
            )}
            <button
              type="button"
              className={`viewer-chip-btn ${liteMode ? 'active' : ''}`}
              onClick={() => setLiteMode(v => !v)}
              title="Toggle lighter graphics quality for slower devices"
            >
              <Cpu size={14} />
              <span>{liteMode ? 'Lite 3D' : 'High 3D'}</span>
            </button>
            <button
              type="button"
              className="viewer-chip-btn"
              onClick={handleResetView}
              aria-label="Reset 3D camera"
            >
              <RotateCcw size={14} />
              <span>Reset</span>
            </button>
          </div>
        </div>

        <div className="protein-3d-conformer-row">
          {structuresList.length > 0 ? (
            <>
              <select
                value={selectedStructureId}
                onChange={(e) => handleStructureChange(e.target.value)}
                className="glass-select viewer-select"
                aria-label="Select primary 3D structure"
              >
                {structuresList.map(s => (
                  <option key={s.id} value={s.id}>
                    {s.type === 'AlphaFold' ? 'Primary: AlphaFold (Predicted)' : `Primary: PDB ${s.id} (${s.method})`}
                  </option>
                ))}
              </select>

              {structuresList.length > 1 && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={overlayEnabled}
                  className={`viewer-overlay-toggle${overlayEnabled ? ' is-active' : ''}`}
                  onClick={() => setOverlayEnabled((prev) => !prev)}
                >
                  <span className="viewer-overlay-switch" aria-hidden="true">
                    <span className="viewer-overlay-switch-knob" />
                  </span>
                  <span>Overlay</span>
                </button>
              )}

              {overlayEnabled && structuresList.length > 1 && (
                <select
                  value={overlayStructureId}
                  onChange={(e) => setOverlayStructureId(e.target.value)}
                  className="glass-select viewer-select viewer-select-overlay"
                  aria-label="Select overlay 3D structure"
                >
                  {structuresList.map(s => (
                    <option key={s.id} value={s.id}>
                      {s.type === 'AlphaFold' ? 'Overlay: AlphaFold' : `Overlay: PDB ${s.id}`}
                    </option>
                  ))}
                </select>
              )}
            </>
          ) : (
            <span className="protein-3d-empty-status">
              {loadingList ? 'Scanning AlphaFold and PDB structures...' : 'No structures available'}
            </span>
          )}
        </div>
      </div>

      {/* Studio-Lit 3D Stage */}
      <div className={`protein-3d-viewport studio-stage ${liteMode ? 'lite-stage' : ''}`}>
        <div className="studio-rim-light" aria-hidden="true" />

        {(loadingList || loading) && (
          <div className="viewer-loading-overlay">
            <Loader2 className="animate-spin" size={32} style={{ color: 'var(--accent-primary)', marginBottom: '10px' }} />
            <span className="protein-3d-loading-text">
              {loadingList ? 'Scanning UniProt and AlphaFold structures...' : `Loading structure ${structureDetails?.id}...`}
            </span>
          </div>
        )}

        {error && (
          <div className="viewer-error-overlay">
            <p className="viewer-error-title">3D structure not available</p>
            <p className="viewer-error-msg">{error}</p>
          </div>
        )}

        <div ref={containerRef} className="protein-3d-canvas-host" />

        {!loadingList && !loading && !error && (
          <div className="viewport-overlay-controls">
            Drag to rotate | Pinch or scroll to zoom | Tap residue to inspect
          </div>
        )}
      </div>

      {/* Interactive Region Inspector (Real UniProt Features Only) */}
      {!loadingList && !loading && !error && (
        <div className="protein-region-inspector glass-card">
          <div className="region-inspector-header">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <MapPin size={15} style={{ color: 'var(--accent-secondary)' }} />
              <span className="region-inspector-title">Region Function Inspector (UniProt)</span>
            </div>
            {selectedRegion && (
              <button type="button" className="viewer-clear-btn" onClick={handleResetView}>
                Clear highlight
              </button>
            )}
          </div>

          {selectedRegion ? (
            <div className="region-inspector-body">
              <div className="region-residue-meta">
                {selectedRegion.resn ? (
                  <span>
                    Selected: <strong>{selectedRegion.resn} {selectedRegion.resi}</strong> (Chain {selectedRegion.chain})
                  </span>
                ) : (
                  <span>
                    Highlighted Span: <strong>Residues {selectedRegion.start} to {selectedRegion.end}</strong>
                  </span>
                )}
                {selectedRegion.plddt !== null && (
                  <span className="region-plddt-tag">
                    AlphaFold pLDDT: {selectedRegion.plddt.toFixed(1)} ({plddtBandLabel(selectedRegion.plddt)})
                  </span>
                )}
              </div>

              {selectedRegion.features && selectedRegion.features.length > 0 ? (
                <div className="region-annotations-list">
                  {selectedRegion.features.map((feat, idx) => (
                    <div key={`${feat.type}-${feat.start}-${idx}`} className="region-annotation-item">
                      <span className="region-annotation-type">{feat.type}</span>
                      <span className="region-annotation-span">aa {feat.start}-{feat.end}</span>
                      <p className="region-annotation-desc">{feat.description}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="region-empty-note">
                  No functional annotation is available in UniProt for residue {selectedRegion.resn ? `${selectedRegion.resn} ` : ''}{selectedRegion.resi}.
                </p>
              )}
            </div>
          ) : (
            <p className="region-empty-note">
              Tap any residue on the 3D model{quickFeatures.length > 0 ? ' or choose a UniProt annotated region below' : ''} to highlight it and view UniProt functional annotations.
            </p>
          )}

          {quickFeatures.length > 0 && (
            <div className="region-quick-pills">
              {quickFeatures.map((feat, idx) => {
                const isActive =
                  selectedRegion &&
                  selectedRegion.start === feat.start &&
                  selectedRegion.end === feat.end;
                return (
                  <button
                    type="button"
                    key={`${feat.type}-${feat.start}-${idx}`}
                    className={`region-pill-btn ${isActive ? 'active' : ''}`}
                    onClick={() => handleSelectFeaturePill(feat)}
                  >
                    <span>{feat.type}: {feat.description.length > 26 ? `${feat.description.slice(0, 24)}...` : feat.description}</span>
                    <small>aa {feat.start}-{feat.end}</small>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Legend */}
      {!loadingList && !loading && !error && structureDetails && (
        <div className="protein-3d-legend glass-card animate-fade-in">
          {structureDetails.type === 'AlphaFold' ? (
            <>
              <div className="protein-3d-legend-summary">
                Model: <strong style={{ color: 'var(--text-main)' }}>AlphaFold {structureDetails.entryId}</strong>
                {' | '}
                Coverage: <strong style={{ color: 'var(--text-main)' }}>{structureDetails.uniprotStart}-{structureDetails.uniprotEnd} ({structureDetails.seqLength} aa)</strong>
              </div>

              {alphaFoldColoring && (
                <div className="plddt-legend-items">
                  <span className="plddt-item">
                    <span className="plddt-dot" style={{ background: '#0053D6' }} />
                    <span>&gt;90 Very High</span>
                  </span>
                  <span className="plddt-item">
                    <span className="plddt-dot" style={{ background: '#65CBFF' }} />
                    <span>70-90 Confident</span>
                  </span>
                  <span className="plddt-item">
                    <span className="plddt-dot" style={{ background: '#FFDB1A' }} />
                    <span>50-70 Low</span>
                  </span>
                  <span className="plddt-item">
                    <span className="plddt-dot" style={{ background: '#FF7D45' }} />
                    <span>&lt;50 Very Low</span>
                  </span>
                </div>
              )}
            </>
          ) : (
            <div className="protein-3d-legend-summary" style={{ width: '100%' }}>
              Model: <strong style={{ color: 'var(--text-main)' }}>PDB {structureDetails.id}</strong>
              {' | '}
              Method: <strong style={{ color: 'var(--text-main)' }}>{structureDetails.method}</strong>
              {' | '}
              Resolution: <strong style={{ color: 'var(--text-main)' }}>{structureDetails.resolution}</strong>
              {' | '}
              Chains: <strong style={{ color: 'var(--text-main)' }}>{structureDetails.chains}</strong>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default Protein3DViewer;
