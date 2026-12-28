import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { prefersReducedMotion } from './lib/motion';
import './InteractionMap.css';

const InteractionMap = ({ comparisonList = [], uniprotId = null }) => {
  const [nodes, setNodes] = useState([]);
  const [links, setLinks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusMessage, setStatusMessage] = useState('');
  const [draggedNode, setDraggedNode] = useState(null);
  const [hoveredNode, setHoveredNode] = useState(null);
  const [hoveredLink, setHoveredLink] = useState(null);

  const svgRef = useRef(null);

  useEffect(() => {
    let active = true;

    const loadInteractions = async () => {
      setLoading(true);
      setStatusMessage('');

      // Scenario A: Selected Protein view - load live STRING-DB interactions only
      if (uniprotId) {
        try {
          const res = await fetch(
            `https://string-db.org/api/json/network?identifiers=${encodeURIComponent(uniprotId)}&species=9606`
          );
          if (!res.ok) throw new Error('STRING-DB network request failed');
          const data = await res.json();

          if (!active) return;

          if (Array.isArray(data) && data.length > 0) {
            const partners = new Set();
            const edges = [];

            data.forEach(item => {
              if (item.preferredName_A) partners.add(item.preferredName_A);
              if (item.preferredName_B) partners.add(item.preferredName_B);
              if (item.preferredName_A && item.preferredName_B) {
                edges.push({
                  source: item.preferredName_A,
                  target: item.preferredName_B,
                  score: item.score
                });
              }
            });

            const partnerList = Array.from(partners);
            const displayPartners = partnerList
              .filter(name => name.toLowerCase() !== uniprotId.toLowerCase())
              .slice(0, 6);

            const centerNodeId =
              partnerList.find(name => name.toLowerCase() === uniprotId.toLowerCase()) || uniprotId;

            const initialNodes = [
              { id: centerNodeId, name: centerNodeId, type: 'Protein', x: 200, y: 150, fixed: false }
            ];

            displayPartners.forEach((name, idx) => {
              const angle = (idx * 2 * Math.PI) / Math.max(displayPartners.length, 1);
              initialNodes.push({
                id: name,
                name,
                type: 'Protein',
                x: 200 + 100 * Math.cos(angle),
                y: 150 + 100 * Math.sin(angle),
                fixed: false
              });
            });

            const initialLinks = [];
            edges.forEach(edge => {
              const sourceNode = initialNodes.find(n => n.id === edge.source);
              const targetNode = initialNodes.find(n => n.id === edge.target);
              if (sourceNode && targetNode) {
                const exists = initialLinks.some(
                  l =>
                    (l.source === edge.source && l.target === edge.target) ||
                    (l.source === edge.target && l.target === edge.source)
                );
                if (!exists) {
                  initialLinks.push({
                    source: edge.source,
                    target: edge.target,
                    details: `STRING-DB score: ${edge.score}`,
                    isReal: true
                  });
                }
              }
            });

            setNodes(initialNodes);
            setLinks(initialLinks);
            setLoading(false);
            return;
          }

          setNodes([]);
          setLinks([]);
          setStatusMessage(`No STRING-DB protein interaction records are available for ${uniprotId}.`);
          setLoading(false);
          return;
        } catch (err) {
          console.warn(`[InteractionMap] STRING-DB lookup failed for ${uniprotId}:`, err);
          if (active) {
            setNodes([]);
            setLinks([]);
            setStatusMessage('STRING-DB interaction data is currently unavailable. Check your connection and try again.');
            setLoading(false);
          }
          return;
        }
      }

      // Scenario B: Comparison list view - query real ChEMBL mechanisms only
      if (!comparisonList || comparisonList.length < 2) {
        if (active) {
          setNodes([]);
          setLinks([]);
          setStatusMessage('Add at least two items to compare to inspect verified ChEMBL drug-target mechanisms.');
          setLoading(false);
        }
        return;
      }

      const initialNodes = comparisonList.map((item, idx) => {
        const angle = (idx * 2 * Math.PI) / comparisonList.length;
        return {
          id: item.id,
          name: item.name,
          type: item.type === 'Protein' ? 'Protein' : 'Drug',
          x: 200 + 100 * Math.cos(angle),
          y: 150 + 100 * Math.sin(angle),
          fixed: false
        };
      });

      if (!active) return;
      setNodes(initialNodes);
      setLinks([]);

      try {
        const drugNodes = initialNodes.filter(n => n.type === 'Drug');
        const proteinNodes = initialNodes.filter(n => n.type === 'Protein');

        if (drugNodes.length === 0 || proteinNodes.length === 0) {
          setStatusMessage('Select both a drug and a protein to check verified ChEMBL mechanism links.');
          setLoading(false);
          return;
        }

        const proteinTargetIds = {};
        await Promise.all(
          proteinNodes.map(async (p) => {
            try {
              const res = await fetch(
                `https://www.ebi.ac.uk/chembl/api/data/target.json?target_components.protein_param.accession=${encodeURIComponent(p.id)}&format=json`
              );
              if (res.ok) {
                const data = await res.json();
                if (data.targets && data.targets.length > 0) {
                  proteinTargetIds[p.id] = data.targets[0].target_chembl_id;
                }
              }
            } catch (err) {
              console.warn(`Error fetching ChEMBL target for ${p.id}:`, err);
            }
          })
        );

        if (!active) return;

        const resolvedLinks = [];
        await Promise.all(
          drugNodes.map(async (d) => {
            try {
              const res = await fetch(
                `https://www.ebi.ac.uk/chembl/api/data/mechanism.json?molecule_chembl_id=${encodeURIComponent(d.id)}&format=json`
              );
              if (res.ok) {
                const data = await res.json();
                const mechanisms = data.mechanisms || [];
                mechanisms.forEach(mech => {
                  proteinNodes.forEach(p => {
                    const targetId = proteinTargetIds[p.id];
                    if (targetId && mech.target_chembl_id === targetId) {
                      resolvedLinks.push({
                        source: d.id,
                        target: p.id,
                        details: mech.mechanism_of_action || 'ChEMBL verified mechanism',
                        isReal: true
                      });
                    }
                  });
                });
              }
            } catch (err) {
              console.warn(`Error fetching mechanisms for drug ${d.id}:`, err);
            }
          })
        );

        if (!active) return;

        setLinks(resolvedLinks);
        if (resolvedLinks.length === 0) {
          setStatusMessage('No verified ChEMBL drug-target mechanism links were found among the selected items.');
        }
        setLoading(false);
      } catch (err) {
        console.error('Error compiling network map links:', err);
        if (active) {
          setStatusMessage('Unable to load ChEMBL mechanism links right now.');
          setLoading(false);
        }
      }
    };

    loadInteractions();

    return () => {
      active = false;
    };
  }, [comparisonList, uniprotId]);

  // Physics simulation loop (skipped when prefers-reduced-motion is enabled)
  useEffect(() => {
    if (nodes.length === 0 || prefersReducedMotion()) return;

    let animFrame;

    const tick = () => {
      setNodes((prevNodes) => {
        if (prevNodes.length === 0) return prevNodes;

        const nextNodes = prevNodes.map(n => ({ ...n }));

        for (let i = 0; i < nextNodes.length; i++) {
          for (let j = i + 1; j < nextNodes.length; j++) {
            const dx = nextNodes[j].x - nextNodes[i].x;
            const dy = nextNodes[j].y - nextNodes[i].y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const minDist = 110;
            if (dist < minDist) {
              const force = (minDist - dist) * 0.08;
              const fx = (dx / dist) * force;
              const fy = (dy / dist) * force;
              if (!nextNodes[j].fixed) {
                nextNodes[j].x += fx;
                nextNodes[j].y += fy;
              }
              if (!nextNodes[i].fixed) {
                nextNodes[i].x -= fx;
                nextNodes[i].y -= fy;
              }
            }
          }
        }

        links.forEach(link => {
          const sourceNode = nextNodes.find(n => n.id === link.source);
          const targetNode = nextNodes.find(n => n.id === link.target);
          if (sourceNode && targetNode) {
            const dx = targetNode.x - sourceNode.x;
            const dy = targetNode.y - sourceNode.y;
            const dist = Math.sqrt(dx * dx + dy * dy) || 1;
            const targetDist = 95;
            const force = (dist - targetDist) * 0.03;
            const fx = (dx / dist) * force;
            const fy = (dy / dist) * force;
            if (!targetNode.fixed) {
              targetNode.x -= fx;
              targetNode.y -= fy;
            }
            if (!sourceNode.fixed) {
              sourceNode.x += fx;
              sourceNode.y += fy;
            }
          }
        });

        nextNodes.forEach(node => {
          if (!node.fixed) {
            node.x += (200 - node.x) * 0.02;
            node.y += (150 - node.y) * 0.02;
          }
          if (node.x < 25) node.x = 25;
          if (node.x > 375) node.x = 375;
          if (node.y < 25) node.y = 25;
          if (node.y > 275) node.y = 275;
        });

        let changed = false;
        for (let i = 0; i < prevNodes.length; i++) {
          if (Math.abs(prevNodes[i].x - nextNodes[i].x) > 0.05 || Math.abs(prevNodes[i].y - nextNodes[i].y) > 0.05) {
            changed = true;
            break;
          }
        }

        return changed ? nextNodes : prevNodes;
      });

      animFrame = requestAnimationFrame(tick);
    };

    animFrame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(animFrame);
  }, [links, nodes.length]);

  const handleMouseDown = (e, node) => {
    e.stopPropagation();
    e.preventDefault();
    setDraggedNode(node.id);
    setNodes(prev => prev.map(n => n.id === node.id ? { ...n, fixed: true } : n));
  };

  const handleMouseMove = (e) => {
    if (!draggedNode || !svgRef.current) return;
    const rect = svgRef.current.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 400;
    const y = ((e.clientY - rect.top) / rect.height) * 300;
    setNodes(prev => prev.map(n => n.id === draggedNode ? { ...n, x, y } : n));
  };

  const handleMouseUp = () => {
    if (!draggedNode) return;
    setNodes(prev => prev.map(n => n.id === draggedNode ? { ...n, fixed: false } : n));
    setDraggedNode(null);
  };

  if (loading) {
    return (
      <div className="interaction-map-container" style={{ padding: '24px', flexDirection: 'column', gap: '10px', color: 'var(--text-muted)' }}>
        <Loader2 className="animate-spin" size={24} style={{ color: 'var(--accent-primary)' }} />
        <span style={{ fontSize: '13px' }}>Loading interaction records...</span>
      </div>
    );
  }

  if (nodes.length === 0) {
    return (
      <div className="interaction-map-container" style={{ padding: '24px', textAlign: 'center', color: 'var(--text-muted)' }}>
        <p style={{ fontSize: '13px', maxWidth: '320px', lineHeight: 1.5, margin: 0 }}>
          {statusMessage || 'No interaction data is available for this selection.'}
        </p>
      </div>
    );
  }

  return (
    <div
      className="interaction-map-container"
      style={{ position: 'relative', width: '100%', height: '100%', overflow: 'hidden' }}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
    >
      <svg
        ref={svgRef}
        viewBox="0 0 400 300"
        className="interaction-svg"
        style={{ width: '100%', height: '100%', display: 'block' }}
      >
        <defs>
          <filter id="glow-magenta" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
          <filter id="glow-cyan" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {links.map((link, i) => {
          const fromNode = nodes.find(n => n.id === link.source);
          const toNode = nodes.find(n => n.id === link.target);
          if (!fromNode || !toNode) return null;

          const isHovered = hoveredLink === link || hoveredNode === fromNode.id || hoveredNode === toNode.id;

          return (
            <g key={`link-${i}`}>
              <line
                x1={fromNode.x}
                y1={fromNode.y}
                x2={toNode.x}
                y2={toNode.y}
                stroke="transparent"
                strokeWidth="10"
                style={{ cursor: 'pointer' }}
                onMouseEnter={() => setHoveredLink(link)}
                onMouseLeave={() => setHoveredLink(null)}
              />
              <line
                x1={fromNode.x}
                y1={fromNode.y}
                x2={toNode.x}
                y2={toNode.y}
                className={`map-link real ${isHovered ? 'hover' : ''}`}
                stroke={isHovered ? '#00f0ff' : 'rgba(6, 182, 212, 0.5)'}
                strokeWidth={isHovered ? '2.5' : '1.5'}
                style={{ transition: 'stroke 0.2s ease, stroke-width 0.2s ease' }}
              />
            </g>
          );
        })}

        {nodes.map(node => {
          const isHovered = hoveredNode === node.id;
          const isDrug = node.type === 'Drug';

          return (
            <g
              key={node.id}
              className={`map-node-group ${isDrug ? 'drug' : 'target'} ${isHovered ? 'hover' : ''}`}
              transform={`translate(${node.x}, ${node.y})`}
              onMouseDown={(e) => handleMouseDown(e, node)}
              onMouseEnter={() => setHoveredNode(node.id)}
              onMouseLeave={() => setHoveredNode(null)}
              style={{ cursor: draggedNode === node.id ? 'grabbing' : 'grab' }}
            >
              <circle
                r={isHovered ? '10' : '7'}
                className="map-node"
                fill={isDrug ? 'var(--accent-secondary)' : 'var(--accent-primary)'}
                filter={isHovered ? (isDrug ? 'url(#glow-magenta)' : 'url(#glow-cyan)') : undefined}
                style={{ transition: 'r 0.2s ease' }}
              />
              <text
                y={isHovered ? '22' : '18'}
                textAnchor="middle"
                className="map-label"
                fill="var(--text-main)"
                fontSize={isHovered ? '11' : '9'}
                fontWeight={isHovered ? 'bold' : 'normal'}
                style={{ transition: 'font-size 0.2s ease, y 0.2s ease', pointerEvents: 'none' }}
              >
                {node.name}
              </text>
            </g>
          );
        })}
      </svg>

      <div
        className="map-overlay glass-card"
        style={{
          position: 'absolute',
          bottom: '8px',
          left: '8px',
          right: '8px',
          background: 'rgba(15, 15, 20, 0.88)',
          padding: '8px 12px',
          borderRadius: '8px',
          border: '1px solid rgba(255,255,255,0.08)',
          fontSize: '11px',
          pointerEvents: 'none',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px'
        }}
      >
        {hoveredLink ? (
          <>
            <span style={{ color: 'var(--text-muted)' }}>Verified Interaction:</span>
            <span style={{ fontWeight: '600', color: 'var(--accent-primary)' }}>{hoveredLink.details}</span>
          </>
        ) : hoveredNode ? (
          <>
            <span style={{ color: 'var(--text-muted)' }}>Selected Entity:</span>
            <span style={{ fontWeight: '600', color: 'var(--text-main)' }}>
              {nodes.find(n => n.id === hoveredNode)?.name} ({hoveredNode})
            </span>
          </>
        ) : statusMessage ? (
          <span style={{ color: 'var(--text-muted)' }}>{statusMessage}</span>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px', color: 'var(--text-muted)' }}>
            <span>Verified STRING-DB / ChEMBL Network</span>
            <span style={{ display: 'flex', gap: '8px' }}>
              <span style={{ color: 'var(--accent-primary)' }}>Protein</span>
              <span style={{ color: 'var(--accent-secondary)' }}>Drug</span>
            </span>
          </div>
        )}
      </div>
    </div>
  );
};

export default InteractionMap;
