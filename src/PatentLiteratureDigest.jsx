import { useEffect, useState } from 'react';
import { BookOpen, ExternalLink, FileText, Award, Search, Loader2 } from 'lucide-react';
import { fetchEuropePMCPublications } from './api';
import './PatentLiteratureDigest.css';

const SAMPLE_PATENTS = [
  {
    title: 'Sample Patent Format: Substituted Thiazine Carboxamides as Cyclooxygenase-2 Inhibitors',
    patentId: 'US 11,485,720 B2 (Sample Example)',
    assignee: 'Reference Sample Entry',
    pubDate: '2024-03-12',
    status: 'Static Sample Example',
    claims: 'Illustrative sample entry showing how granted patent metadata and claim abstracts are structured. Use the external search links below to query live patent registries.',
    doi: 'https://patents.google.com/?q=cyclooxygenase+inhibitor'
  },
  {
    title: 'Sample Patent Format: Allosteric Kinase Inhibitors for Oncology Targets',
    patentId: 'WIPO Reference Sample',
    assignee: 'Reference Sample Entry',
    pubDate: '2025-01-22',
    status: 'Static Sample Example',
    claims: 'Illustrative sample entry only. Live patent family data requires querying Google Patents or WIPO PATENTSCOPE directly.',
    doi: 'https://patentscope.wipo.int/'
  }
];

const QUICK_TOPICS = ['BRCA1', 'EGFR', 'Imatinib', 'Aspirin', 'TP53'];

export default function PatentLiteratureDigest() {
  const [activeTab, setActiveTab] = useState('publications');
  const [query, setQuery] = useState('BRCA1');
  const [inputQuery, setInputQuery] = useState('BRCA1');
  const [publications, setPublications] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    const loadLiterature = async () => {
      setLoading(true);
      const data = await fetchEuropePMCPublications(query, 6);
      if (!cancelled) {
        setPublications(data);
        setLoading(false);
      }
    };
    loadLiterature();
    return () => {
      cancelled = true;
    };
  }, [query]);

  const handleSearch = (e) => {
    e.preventDefault();
    if (inputQuery.trim()) {
      setQuery(inputQuery.trim());
    }
  };

  return (
    <div className="patent-digest-container glass-card">
      <div className="digest-header">
        <div className="header-title">
          <BookOpen className="header-icon" size={24} />
          <div>
            <h3>Literature & Patent Reference Digest</h3>
            <p className="subtitle">Live Europe PMC publication search alongside labeled patent reference examples</p>
          </div>
        </div>
        <span className="version-badge"><BookOpen size={14} /> Europe PMC Live</span>
      </div>

      <div className="tab-nav">
        <button
          type="button"
          className={`tab-btn ${activeTab === 'publications' ? 'active' : ''}`}
          onClick={() => setActiveTab('publications')}
        >
          <FileText size={16} /> Live Europe PMC Literature ({publications.length})
        </button>
        <button
          type="button"
          className={`tab-btn ${activeTab === 'patents' ? 'active' : ''}`}
          onClick={() => setActiveTab('patents')}
        >
          <Award size={16} /> Sample Patent Examples ({SAMPLE_PATENTS.length})
        </button>
      </div>

      {activeTab === 'publications' ? (
        <div className="cards-list">
          <form onSubmit={handleSearch} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <input
              type="text"
              value={inputQuery}
              onChange={(e) => setInputQuery(e.target.value)}
              placeholder="Search Europe PMC (gene, drug, disease)..."
              style={{
                flex: '1 1 220px',
                minHeight: '44px',
                padding: '10px 14px',
                borderRadius: '10px',
                border: '1px solid var(--border-color)',
                background: 'rgba(0, 0, 0, 0.25)',
                color: 'var(--text-main)',
                fontSize: '13px'
              }}
            />
            <button type="submit" className="primary-button" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', minHeight: '44px' }}>
              <Search size={15} /> Search
            </button>
          </form>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {QUICK_TOPICS.map(topic => (
              <button
                type="button"
                key={topic}
                className={`tab-btn ${query === topic ? 'active' : ''}`}
                style={{ minHeight: '44px', padding: '8px 14px', fontSize: '12px' }}
                onClick={() => {
                  setInputQuery(topic);
                  setQuery(topic);
                }}
              >
                {topic}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="digest-card glass-card" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '10px', padding: '32px', color: 'var(--text-muted)' }}>
              <Loader2 className="animate-spin" size={20} />
              <span>Querying Europe PMC for "{query}"...</span>
            </div>
          ) : publications.length === 0 ? (
            <div className="digest-card glass-card" style={{ textAlign: 'center', padding: '28px', color: 'var(--text-muted)' }}>
              No live Europe PMC publications were returned for "{query}". Check your connection or try another term.
            </div>
          ) : (
            publications.map((pub, idx) => (
              <div key={`${pub.id}-${idx}`} className="digest-card glass-card">
                <div className="card-top">
                  <span className="pmid-badge">{pub.id}</span>
                  <span className="journal-badge">{pub.journal} ({pub.year})</span>
                </div>
                <h4 className="card-title">{pub.title}</h4>
                <p className="assignee-line">Authors: {pub.authors} | Citations: {pub.citations}</p>
                <a href={pub.url} target="_blank" rel="noreferrer" className="link-btn">
                  <span>Open on Europe PMC / DOI</span>
                  <ExternalLink size={14} />
                </a>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="cards-list">
          <div className="digest-card glass-card" style={{ borderColor: 'rgba(245, 158, 11, 0.35)', background: 'rgba(245, 158, 11, 0.08)' }}>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--text-main)' }}>
              <strong>Sample Examples Notice:</strong> The cards below are static sample format examples, not live patent registry filings. Use Google Patents or WIPO PATENTSCOPE to verify current legal status and claims.
            </p>
          </div>
          {SAMPLE_PATENTS.map((p, idx) => (
            <div key={idx} className="digest-card glass-card">
              <div className="card-top">
                <span className="patent-badge">{p.patentId}</span>
                <span className="status-badge">{p.status}</span>
              </div>
              <h4 className="card-title">{p.title}</h4>
              <p className="assignee-line">{p.assignee} | Reference Date: {p.pubDate}</p>
              <div className="claims-box">
                <span className="box-label">Sample Description:</span>
                <p>{p.claims}</p>
              </div>
              <a href={p.doi} target="_blank" rel="noreferrer" className="link-btn">
                <span>Search External Patent Registry</span>
                <ExternalLink size={14} />
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
