/**
 * Project AURA - Unified API Bridge
 * Integrates multiple biomedical data sources without fabricating fallback data.
 */

import { isProteinTypeOrId, isTrialTypeOrId, normalizeEntityType } from './lib/routing';
import { formatTrialPhase, formatTrialStatus, getTrialStatusBadgeClass } from './lib/trialFormat';

export { formatTrialPhase, formatTrialStatus, getTrialStatusBadgeClass };

const CHEMBL_BASE = 'https://www.ebi.ac.uk/chembl/api/data';
const UNIPROT_BASE = 'https://rest.uniprot.org/uniprotkb';
const CLINICAL_TRIALS_BASE = 'https://clinicaltrials.gov/api/v2/studies';

const PRESERVED_ACRONYMS = new Set([
  'DNA', 'RNA', 'ATP', 'ADP', 'AMP', 'GTP', 'GDP', 'HIV', 'HCV', 'HBV',
  'EGFR', 'HER2', 'VEGF', 'TNF', 'IL', 'NSAID', 'PEG', 'COX', 'CYP',
  'II', 'III', 'IV', 'VI', 'VII', 'VIII', 'IX', 'XI', 'XII', 'HCL',
]);

export function sanitizeCopyDashes(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/[\u2014\u2013]/g, '-').replace(/\s+/g, ' ').trim();
}

export function formatHumanReadableDrugName(rawName) {
  const clean = sanitizeCopyDashes(rawName || '');
  if (!clean) return '';
  if (/^CHEMBL\d+$/i.test(clean)) return clean.toUpperCase();

  // Only normalize strings that are all-uppercase (like ChEMBL pref_name "ASPIRIN" or "INSULIN HUMAN")
  const hasLetters = /[A-Z]/i.test(clean);
  const isAllCaps = hasLetters && clean === clean.toUpperCase();
  if (!isAllCaps) return clean;

  return clean
    .split(/\s+/)
    .map((word, idx) => {
      const upper = word.replace(/[^A-Z0-9]/g, '');
      if (PRESERVED_ACRONYMS.has(upper)) return word;
      if (/^[0-9-]+$/.test(word)) return word;
      const lower = word.toLowerCase();
      if (idx === 0) {
        return lower.replace(/[a-z]/, (c) => c.toUpperCase());
      }
      return lower;
    })
    .join(' ');
}

export function parseMaxPhase(rawMaxPhase) {
  if (rawMaxPhase === null || rawMaxPhase === undefined || rawMaxPhase === '') return null;
  const num = Number(rawMaxPhase);
  return Number.isFinite(num) ? num : null;
}

export function formatClinicalPhaseLabel(parsedPhase) {
  if (parsedPhase === null || parsedPhase === undefined || !Number.isFinite(parsedPhase)) return null;
  const rounded = Math.round(parsedPhase);
  const labels = {
    0: 'Preclinical',
    1: 'Phase I',
    2: 'Phase II',
    3: 'Phase III',
    4: 'Approved (Phase IV)',
  };
  if (Math.abs(parsedPhase - rounded) < 0.01 && labels[rounded]) {
    return labels[rounded];
  }
  return `Phase ${Number.isInteger(parsedPhase) ? parsedPhase : parsedPhase.toFixed(1)}`;
}

/**
 * Format UniProt function text cleanly without truncating PubMed IDs mid-token.
 * Compacts long PubMed citation lists into "(PubMed:ID1, PubMed:ID2, and N more)"
 * and trims at sentence or safe non-citation boundaries.
 */
export function formatUniProtFunctionSummary(rawFunc, maxLength = 320) {
  const cleaned = sanitizeCopyDashes(rawFunc || '');
  if (!cleaned) return '';

  // Compact parenthetical PubMed citation lists to show full IDs + "and N more"
  const compacted = cleaned.replace(/\(([^()]*PubMed:\d+[^()]*)\)/g, (fullMatch, inner) => {
    const parts = inner.split(',').map((p) => p.trim()).filter(Boolean);
    const pubmeds = [];
    const others = [];
    for (const part of parts) {
      if (/^PubMed:\d+$/i.test(part)) {
        pubmeds.push(part);
      } else {
        others.push(part);
      }
    }
    if (pubmeds.length === 0) return fullMatch;
    const shown = pubmeds.slice(0, 2);
    const remaining = pubmeds.length - shown.length;
    const segments = [...shown];
    if (remaining > 0) {
      segments.push(`and ${remaining} more`);
    }
    if (others.length > 0) {
      segments.push(...others);
    }
    return `(${segments.join(', ')})`;
  });

  if (compacted.length <= maxLength) {
    return compacted;
  }

  // Split into complete sentences while respecting parenthetical citations ending with ")."
  const sentences = compacted.match(/[^.!?]+(?:\([^)]*\))?[.!?]+(?=\s|$)|[^.!?]+$/g) || [compacted];
  const firstSentence = sentences[0].trim();

  // Keep complete first sentence if reasonably concise (avoids cutting citations at end of sentence 1)
  if (firstSentence.length <= maxLength + 90) {
    let acc = firstSentence;
    for (let i = 1; i < sentences.length; i++) {
      const candidate = `${acc} ${sentences[i].trim()}`;
      if (candidate.length <= maxLength) {
        acc = candidate;
      } else {
        break;
      }
    }
    return acc;
  }

  // Fallback for an unusually long single sentence: never cut inside a (...) group or mid-token
  let slice = compacted.slice(0, maxLength);
  const openParen = slice.lastIndexOf('(');
  const closeParen = slice.lastIndexOf(')');
  if (openParen > closeParen) {
    // Cut landed inside a parenthetical (e.g. "(PubMed:...") - step back before the "("
    slice = slice.slice(0, openParen).trim();
  } else {
    // Trim back to the last clean word boundary
    const lastSpace = slice.lastIndexOf(' ');
    if (lastSpace > 40) {
      slice = slice.slice(0, lastSpace).trim();
    }
  }
  slice = slice.replace(/[,;:\s]+$/, '');
  return slice.endsWith('.') ? slice : `${slice}.`;
}

function trimToSentence(text, maxLength = 260) {
  const clean = sanitizeCopyDashes(text || '');
  if (!clean) return '';
  if (clean.length <= maxLength) return clean;
  const sentences = clean.match(/[^.!?]+[.!?]+(?=\s|$)|[^.!?]+$/g) || [clean];
  if (sentences[0].trim().length <= maxLength + 40) {
    let acc = sentences[0].trim();
    for (let i = 1; i < sentences.length; i++) {
      const next = `${acc} ${sentences[i].trim()}`;
      if (next.length <= maxLength) {
        acc = next;
      } else {
        break;
      }
    }
    return acc;
  }
  let cut = clean.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  if (lastSpace > 40) cut = cut.slice(0, lastSpace);
  cut = cut.replace(/[,;:\s]+$/, '');
  return `${cut}.`;
}

export function buildDrugSummarySentence({
  moleculeType = null,
  clinicalPhase = null,
  maxPhase = null,
  firstApproval = null,
  routes = [],
  mechanismOfAction = null,
  pubchemDescription = null,
}) {
  const parts = [];
  const lowerType = moleculeType ? moleculeType.toLowerCase() : 'compound';
  const isApproved = maxPhase === 4 || (typeof clinicalPhase === 'string' && clinicalPhase.toLowerCase().includes('approved'));

  const qualifiers = [];
  if (firstApproval) qualifiers.push(`first approved ${firstApproval}`);
  if (Array.isArray(routes) && routes.length > 0) qualifiers.push(routes.join(', '));

  if (isApproved) {
    parts.push(
      `Approved ${lowerType}${qualifiers.length > 0 ? ` (${qualifiers.join(', ')})` : ''}.`
    );
  } else if (clinicalPhase) {
    parts.push(
      `${moleculeType || 'Compound'} at ${clinicalPhase} in ChEMBL${qualifiers.length > 0 ? ` (${qualifiers.join(', ')})` : ''}.`
    );
  } else if (moleculeType) {
    parts.push(
      `${moleculeType} recorded in ChEMBL${qualifiers.length > 0 ? ` (${qualifiers.join(', ')})` : ''}.`
    );
  }

  if (mechanismOfAction && mechanismOfAction !== 'N/A') {
    const cleanMoa = sanitizeCopyDashes(mechanismOfAction).replace(/\.$/, '');
    parts.push(`Mechanism of action: ${cleanMoa}.`);
  }

  if (pubchemDescription) {
    const cleanDesc = trimToSentence(pubchemDescription, 240);
    if (cleanDesc) parts.push(cleanDesc);
  }

  return parts.join(' ').trim();
}

export const fetchPubChemDescription = async (compoundName) => {
  if (!compoundName) return null;
  const cleanName = String(compoundName).trim();
  if (!cleanName || /^CHEMBL\d+$/i.test(cleanName)) return null;

  try {
    const url = `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(cleanName)}/description/JSON`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const entries = (data?.InformationList?.Information || []).filter(
      (item) => typeof item?.Description === 'string' && item.Description.trim().length > 20
    );
    if (entries.length === 0) return null;

    const preferredSources = ['ChEBI', 'NCI Thesaurus', 'NCIt', 'MeSH', 'DrugBank', 'FDA', 'Wikipedia'];
    const best =
      entries.find((e) =>
        preferredSources.some((src) => String(e.DescriptionSourceName || '').toLowerCase().includes(src.toLowerCase()))
      ) ||
      entries.find((e) => !/oehha|prop\s*65|hazard/i.test(String(e.DescriptionSourceName || ''))) ||
      entries[0];

    return {
      description: trimToSentence(best.Description, 260),
      source: sanitizeCopyDashes(best.DescriptionSourceName || 'PubChem'),
    };
  } catch {
    return null;
  }
};

export const searchBiomedicalData = async (query) => {
  if (!query || query.length < 3) return { drugs: [], proteins: [], trials: [] };

  try {
    const [drugs, proteins, trials] = await Promise.all([
      searchDrugs(query),
      searchProteins(query),
      searchTrials(query)
    ]);

    return { drugs, proteins, trials };
  } catch (error) {
    console.error('Search failed:', error);
    return { drugs: [], proteins: [], trials: [] };
  }
};

async function searchDrugs(query) {
  try {
    const response = await fetch(`${CHEMBL_BASE}/molecule/search?q=${encodeURIComponent(query)}&format=json&limit=5`);
    if (!response.ok) return [];
    const data = await response.json();
    return (data.molecules || []).map(m => {
      const rawName = m.pref_name || m.molecule_synonyms?.[0]?.molecule_synonym || m.molecule_chembl_id || 'Unnamed Molecule';
      const readableName = formatHumanReadableDrugName(rawName);
      const molType = m.molecule_type || '';
      const displayType = molType.toLowerCase() === 'small molecule' ? 'Small molecule' : 'Drug';
      const parsedPhase = parseMaxPhase(m.max_phase);
      const detailParts = [];
      if (molType) detailParts.push(molType);
      if (parsedPhase !== null) {
        detailParts.push(parsedPhase === 4 ? 'Approved' : formatClinicalPhaseLabel(parsedPhase));
      }
      return {
        id: m.molecule_chembl_id,
        name: readableName,
        type: displayType,
        details: detailParts.length > 0 ? detailParts.join(' | ') : 'ChEMBL compound record'
      };
    });
  } catch { return []; }
}

async function searchProteins(query) {
  try {
    const response = await fetch(`${UNIPROT_BASE}/search?query=${encodeURIComponent(query)}&format=json&size=5`);
    if (!response.ok) return [];
    const data = await response.json();
    return (data.results || []).map(r => {
      const geneName = sanitizeCopyDashes(r.genes?.[0]?.geneName?.value || '');
      const fullName = sanitizeCopyDashes(r.proteinDescription?.recommendedName?.fullName?.value || '');
      return {
        id: r.primaryAccession,
        name: geneName || fullName || r.primaryAccession,
        type: 'Protein',
        details: fullName || (r.organism?.scientificName ? `UniProt protein (${sanitizeCopyDashes(r.organism.scientificName)})` : '')
      };
    });
  } catch { return []; }
}

async function searchTrials(query) {
  try {
    const response = await fetch(`${CLINICAL_TRIALS_BASE}?query.term=${encodeURIComponent(query)}&pageSize=5`);
    if (!response.ok) return [];
    const data = await response.json();
    return (data.studies || []).map(s => ({
      id: s.protocolSection?.identificationModule?.nctId || 'N/A',
      name: sanitizeCopyDashes(s.protocolSection?.identificationModule?.briefTitle || 'Untitled Study'),
      type: 'Clinical Trial',
      details: s.protocolSection?.statusModule?.overallStatus
        ? formatTrialStatus(s.protocolSection.statusModule.overallStatus)
        : 'Status unavailable'
    }));
  } catch { return []; }
}

export const fetchRecentTrials = async (pageSize = 50) => {
  try {
    const response = await fetch(`${CLINICAL_TRIALS_BASE}?pageSize=${pageSize}&sort=LastUpdatePostDate:desc`);
    if (!response.ok) return [];
    const data = await response.json();
    const studies = data.studies || [];
    return studies.map(s => {
      const rawStatus = s.protocolSection?.statusModule?.overallStatus || 'UNKNOWN';
      const rawPhases = s.protocolSection?.designModule?.phases || [];
      return {
        id: s.protocolSection?.identificationModule?.nctId || 'N/A',
        title: sanitizeCopyDashes(s.protocolSection?.identificationModule?.briefTitle || 'Untitled Study'),
        rawStatus,
        status: formatTrialStatus(rawStatus),
        rawPhases,
        phase: formatTrialPhase(rawPhases),
        sponsor: sanitizeCopyDashes(s.protocolSection?.sponsorCollaboratorsModule?.leadSponsor?.name || 'Unknown Sponsor'),
        lastUpdate: s.protocolSection?.statusModule?.lastUpdateSubmitDate || null,
        country: sanitizeCopyDashes(s.protocolSection?.contactsLocationsModule?.locations?.[0]?.country || 'Unknown')
      };
    });
  } catch (error) {
    console.error('Failed to fetch trials:', error);
    return [];
  }
};

export const fetchLiveDatabaseStats = async () => {
  try {
    const [trialsRes, moleculesRes] = await Promise.all([
      fetch(`${CLINICAL_TRIALS_BASE}?filter.overallStatus=RECRUITING&countTotal=true&pageSize=1`).catch(() => null),
      fetch(`${CHEMBL_BASE}/molecule.json?limit=1&format=json`).catch(() => null)
    ]);

    let trialsCount = null;
    let moleculesCount = null;

    if (trialsRes && trialsRes.ok) {
      const data = await trialsRes.json();
      if (typeof data.totalCount === 'number') {
        trialsCount = data.totalCount;
      }
    }

    if (moleculesRes && moleculesRes.ok) {
      const data = await moleculesRes.json();
      if (data.page_meta && typeof data.page_meta.total_count === 'number') {
        moleculesCount = data.page_meta.total_count;
      }
    }

    return {
      trials: trialsCount,
      molecules: moleculesCount,
      live: trialsCount !== null || moleculesCount !== null
    };
  } catch (error) {
    console.error('Failed to fetch live database stats:', error);
    return {
      trials: null,
      molecules: null,
      live: false
    };
  }
};

// Honest fallback metrics: never invent IC50, Ki, assays, enrollment, phase, or dates.
export const getFallbackMetrics = (item) => {
  if (!item) {
    return {
      label1: 'IC50', value1: 'N/A',
      label2: 'Ki', value2: 'N/A',
      label3: 'Efficiency', value3: 'N/A',
      available: false
    };
  }

  const isTrial = isTrialTypeOrId(item.type, item.id);
  const isProtein = isProteinTypeOrId(item.type, item.id);

  if (isTrial) {
    return {
      label1: 'Enrollment', value1: 'N/A',
      label2: 'Phase', value2: 'N/A',
      label3: 'Completion', value3: 'N/A',
      available: false
    };
  }

  if (isProtein) {
    return {
      label1: 'Median IC50', value1: 'N/A',
      label2: 'Median Ki', value2: 'N/A',
      label3: 'Assay Count', value3: 'N/A',
      available: false
    };
  }

  return {
    label1: 'IC50', value1: 'N/A',
    label2: 'Ki', value2: 'N/A',
    label3: 'Efficiency', value3: 'N/A',
    available: false
  };
};

// Fetch live metrics from registries
export const fetchLiveMetrics = async (item) => {
  if (!item || !item.id) {
    return getFallbackMetrics(item);
  }

  const isTrial = isTrialTypeOrId(item.type, item.id);
  const isProtein = isProteinTypeOrId(item.type, item.id);

  try {
    if (isTrial) {
      const response = await fetch(`${CLINICAL_TRIALS_BASE}/${encodeURIComponent(item.id)}`);
      if (!response.ok) throw new Error('Trial API failed');
      const data = await response.json();

      const ps = data.protocolSection || {};
      const count = ps.designModule?.enrollmentInfo?.count ?? 'N/A';
      const countType = ps.designModule?.enrollmentInfo?.type
        ? ` (${ps.designModule.enrollmentInfo.type.replace(/_/g, ' ').toLowerCase()})`
        : '';
      const phases = ps.designModule?.phases || [];
      const phaseStr = phases.length > 0 ? formatTrialPhase(phases) : 'Not Applicable';
      const completion = ps.statusModule?.completionDateStruct?.date || ps.statusModule?.completionDateStruct?.year || 'N/A';

      return {
        label1: 'Enrollment', value1: count !== 'N/A' ? `${count}${countType}` : 'N/A',
        label2: 'Phase', value2: phaseStr,
        label3: 'Completion', value3: completion,
        available: count !== 'N/A' || phases.length > 0 || completion !== 'N/A'
      };
    }

    if (isProtein) {
      const targetRes = await fetch(`${CHEMBL_BASE}/target.json?target_components.protein_param.accession=${encodeURIComponent(item.id)}&format=json`);
      if (!targetRes.ok) throw new Error('Target component resolution failed');
      const targetData = await targetRes.json();
      const targets = targetData.targets || [];
      if (targets.length === 0) {
        return getFallbackMetrics(item);
      }
      const targetId = targets[0].target_chembl_id;

      const actRes = await fetch(`${CHEMBL_BASE}/activity.json?target_chembl_id=${encodeURIComponent(targetId)}&limit=100&format=json`);
      if (!actRes.ok) throw new Error('Target activities fetch failed');
      const actData = await actRes.json();
      const activities = actData.activities || [];

      const ic50s = activities
        .filter(a => a.standard_type === 'IC50' && a.standard_value && a.standard_units === 'nM')
        .map(a => parseFloat(a.standard_value))
        .filter(v => !Number.isNaN(v))
        .sort((a, b) => a - b);
      const kis = activities
        .filter(a => a.standard_type === 'Ki' && a.standard_value && a.standard_units === 'nM')
        .map(a => parseFloat(a.standard_value))
        .filter(v => !Number.isNaN(v))
        .sort((a, b) => a - b);

      const getMedian = (arr) => {
        if (arr.length === 0) return 'N/A';
        const mid = Math.floor(arr.length / 2);
        const val = arr.length % 2 !== 0 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
        return `${val.toFixed(1)} nM`;
      };

      return {
        label1: 'Median IC50', value1: getMedian(ic50s),
        label2: 'Median Ki', value2: getMedian(kis),
        label3: 'Assay Count', value3: activities.length > 0 ? `${activities.length} assays` : 'N/A',
        available: activities.length > 0
      };
    }

    // Drug / Small molecule
    const actRes = await fetch(`${CHEMBL_BASE}/activity.json?molecule_chembl_id=${encodeURIComponent(item.id)}&limit=50&format=json`);
    if (!actRes.ok) throw new Error('Molecule activities fetch failed');
    const actData = await actRes.json();
    const activities = actData.activities || [];

    const ic50 = activities.find(a => a.standard_type === 'IC50' && a.standard_value && a.standard_units === 'nM');
    const ki = activities.find(a => a.standard_type === 'Ki' && a.standard_value && a.standard_units === 'nM');
    const efficiency = activities.find(a => a.ligand_efficiency && a.ligand_efficiency.le);

    const ic50Val = ic50 ? `${parseFloat(ic50.standard_value).toFixed(1)} nM` : 'N/A';
    const kiVal = ki ? `${parseFloat(ki.standard_value).toFixed(1)} nM` : 'N/A';
    const effVal = efficiency ? parseFloat(efficiency.ligand_efficiency.le).toFixed(2) : 'N/A';

    return {
      label1: 'IC50', value1: ic50Val,
      label2: 'Ki', value2: kiVal,
      label3: 'Efficiency', value3: effVal,
      available: ic50Val !== 'N/A' || kiVal !== 'N/A' || effVal !== 'N/A'
    };
  } catch (error) {
    console.warn(`[fetchLiveMetrics] Failed to fetch live data for ${item.id}:`, error);
    return getFallbackMetrics(item);
  }
};

// fetchFDASafetyData - queries openFDA for adverse event reports; never fabricates counts
export const fetchFDASafetyData = async (drugName) => {
  if (!drugName) return null;
  const cleanName = drugName.trim().toUpperCase();

  try {
    const urls = {
      total: `https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:%22${encodeURIComponent(cleanName)}%22&limit=1`,
      death: `https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:%22${encodeURIComponent(cleanName)}%22+AND+seriousnessdeath:1&limit=1`,
      hosp: `https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:%22${encodeURIComponent(cleanName)}%22+AND+seriousnesshospitalization:1&limit=1`,
      reactions: `https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:%22${encodeURIComponent(cleanName)}%22&count=patient.reaction.reactionmeddrapt.exact&limit=5`,
      gender: `https://api.fda.gov/drug/event.json?search=patient.drug.medicinalproduct:%22${encodeURIComponent(cleanName)}%22&count=patient.patientsex`
    };

    const [totalRes, deathRes, hospRes, reactionsRes, genderRes] = await Promise.all([
      fetch(urls.total).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(urls.death).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(urls.hosp).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(urls.reactions).then(r => r.ok ? r.json() : null).catch(() => null),
      fetch(urls.gender).then(r => r.ok ? r.json() : null).catch(() => null)
    ]);

    const total = totalRes?.meta?.results?.total || 0;
    if (total === 0) {
      return null;
    }

    const death = deathRes?.meta?.results?.total || 0;
    const hosp = hospRes?.meta?.results?.total || 0;
    const reactions = reactionsRes?.results || [];

    const genderResults = genderRes?.results || [];
    let maleCount = 0;
    let femaleCount = 0;
    genderResults.forEach(g => {
      if (g.term === 1) maleCount = g.count;
      if (g.term === 2) femaleCount = g.count;
    });

    const totalGender = maleCount + femaleCount;
    const gender = totalGender > 0
      ? {
          male: Math.round((maleCount / totalGender) * 100),
          female: 100 - Math.round((maleCount / totalGender) * 100)
        }
      : null;

    return {
      available: true,
      total,
      death,
      hospitalization: hosp,
      reactions: reactions.map(r => ({ term: r.term, count: r.count })),
      gender
    };
  } catch (error) {
    console.warn(`[fetchFDASafetyData] Failed to fetch live openFDA safety data for ${drugName}:`, error);
    return null;
  }
};

// fetchPubChemData - pulls canonical chemical info from PubChem; never fabricates descriptors
export const fetchPubChemData = async (drugName) => {
  if (!drugName) return null;
  const cleanName = drugName.trim();
  const isSmiles = cleanName.includes('=') || cleanName.includes('(') || (cleanName.length > 15 && !cleanName.includes(' '));

  try {
    const url = isSmiles
      ? `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/${encodeURIComponent(cleanName)}/property/MolecularWeight,XLogP,HBondDonorCount,HBondAcceptorCount,CanonicalSMILES,MolecularFormula/JSON`
      : `https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/${encodeURIComponent(cleanName)}/property/MolecularWeight,XLogP,HBondDonorCount,HBondAcceptorCount,CanonicalSMILES,MolecularFormula/JSON`;

    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const props = data?.PropertyTable?.Properties?.[0];
    if (!props) return null;

    return {
      weight: props.MolecularWeight !== undefined ? parseFloat(props.MolecularWeight) : null,
      logP: props.XLogP !== undefined ? parseFloat(props.XLogP) : null,
      donors: props.HBondDonorCount !== undefined ? parseInt(props.HBondDonorCount, 10) : null,
      acceptors: props.HBondAcceptorCount !== undefined ? parseInt(props.HBondAcceptorCount, 10) : null,
      smiles: props.CanonicalSMILES || (isSmiles ? cleanName : ''),
      formula: props.MolecularFormula || ''
    };
  } catch (error) {
    console.warn(`[fetchPubChemData] Failed to fetch PubChem data for ${drugName}:`, error);
    return null;
  }
};

// fetchReactomePathways - pulls pathway lists for proteins; returns [] when unavailable
export const fetchReactomePathways = async (uniprotId) => {
  if (!uniprotId) return [];
  const cleanId = uniprotId.trim();

  try {
    const res = await fetch(`https://reactome.org/ContentService/data/pathways/low/entity/${encodeURIComponent(cleanId)}/allForm`);
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) return [];

    return data.slice(0, 8).map(p => ({
      name: p.displayName || 'Unnamed Pathway',
      id: p.stId,
      url: `https://reactome.org/PathwayBrowser/#/${p.stId}`
    }));
  } catch (error) {
    console.warn(`[fetchReactomePathways] Failed to fetch Reactome pathways for ${uniprotId}:`, error);
    return [];
  }
};

// fetchEuropePMCPublications - searches Europe PMC for real research literature; returns [] when unavailable
export const fetchEuropePMCPublications = async (query, pageSize = 5) => {
  if (!query) return [];
  const cleanQuery = query.trim();

  try {
    const res = await fetch(
      `https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=${encodeURIComponent(cleanQuery)}&format=json&pageSize=${pageSize}`
    );
    if (!res.ok) return [];
    const data = await res.json();
    const results = data?.resultList?.result || [];

    return results.map(r => ({
      id: r.pmid ? `PMID: ${r.pmid}` : (r.id || 'Europe PMC'),
      title: r.title || 'Untitled Research Article',
      authors: r.authorString || 'Authors not listed',
      journal: r.journalTitle || 'Journal not listed',
      year: r.pubYear || 'N/A',
      citations: r.citationCount !== undefined ? parseInt(r.citationCount, 10) : 0,
      url: r.doi ? `https://doi.org/${r.doi}` : `https://europepmc.org/article/MED/${r.id}`
    }));
  } catch (error) {
    console.warn(`[fetchEuropePMCPublications] Failed to fetch live literature:`, error);
    return [];
  }
};

// fetchEnsemblGenomics - fetches genomic locus and splice transcripts; returns null when unavailable
export const fetchEnsemblGenomics = async (geneSymbol) => {
  if (!geneSymbol) return null;
  const cleanSymbol = geneSymbol.trim();

  try {
    const res = await fetch(
      `https://rest.ensembl.org/lookup/symbol/homo_sapiens/${encodeURIComponent(cleanSymbol)}?expand=1&content-type=application/json`
    );
    if (!res.ok) return null;
    const data = await res.json();

    const chromosome = data.seq_region_name || null;
    if (!chromosome) return null;

    const start = data.start ? data.start.toLocaleString() : 'N/A';
    const end = data.end ? data.end.toLocaleString() : 'N/A';
    const strand = data.strand === 1 ? '+' : (data.strand === -1 ? '-' : 'N/A');
    const transcripts = data.Transcript || [];

    return {
      chromosome,
      start,
      end,
      strand,
      transcripts: transcripts.slice(0, 8).map(t => ({
        id: t.id,
        name: t.display_name || t.id,
        length: t.length || 0,
        biotype: t.biotype || 'N/A'
      }))
    };
  } catch (error) {
    console.warn(`[fetchEnsemblGenomics] Failed to fetch live Ensembl genomics:`, error);
    return null;
  }
};

// fetchGTExExpression - queries tissue expression levels from GTEx Portal; returns [] when unavailable
export const fetchGTExExpression = async (geneSymbol) => {
  if (!geneSymbol) return [];
  const cleanSymbol = geneSymbol.trim();

  try {
    const ensemblRes = await fetch(
      `https://rest.ensembl.org/lookup/symbol/homo_sapiens/${encodeURIComponent(cleanSymbol)}?content-type=application/json`
    );
    if (!ensemblRes.ok) return [];
    const ensemblData = await ensemblRes.json();
    const ensemblId = ensemblData.id;
    if (!ensemblId) return [];

    const gtexRes = await fetch(
      `https://gtexportal.org/api/v2/expression/medianGeneExpression?gencodeId=${encodeURIComponent(ensemblId)}&datasetId=gtex_v8`
    );
    if (!gtexRes.ok) return [];
    const gtexData = await gtexRes.json();
    const results = gtexData?.medianGeneExpression || [];

    if (results.length === 0) return [];

    const tissueMap = {
      'Brain - Cortex': 'Brain',
      'Heart - Left Ventricle': 'Heart',
      'Liver': 'Liver',
      'Lung': 'Lung',
      'Muscle - Skeletal': 'Skeletal Muscle',
      'Kidney - Cortex': 'Kidney',
      'Pancreas': 'Pancreas',
      'Spleen': 'Spleen',
      'Thyroid': 'Thyroid'
    };

    const parsedExpression = [];
    Object.entries(tissueMap).forEach(([gtexTissue, label]) => {
      const match = results.find(r => r.tissueSiteDetailId === gtexTissue);
      if (match && typeof match.median === 'number') {
        parsedExpression.push({
          tissue: label,
          tpm: parseFloat(match.median.toFixed(2))
        });
      }
    });

    return parsedExpression;
  } catch (error) {
    console.warn(`[fetchGTExExpression] Failed to fetch live GTEx data:`, error);
    return [];
  }
};

// fetchGWASAssociations - queries disease traits from EBI GWAS Catalog without attaching fake rsIDs or pathogenicity
export const fetchGWASAssociations = async (geneSymbol) => {
  if (!geneSymbol) return [];
  const cleanSymbol = geneSymbol.trim();

  try {
    const res = await fetch(`https://www.ebi.ac.uk/gwas/rest/api/studies?q=${encodeURIComponent(cleanSymbol)}`);
    if (!res.ok) return [];
    const data = await res.json();
    const studies = data?._embedded?.studies || [];
    if (studies.length === 0) return [];

    const seenTraits = new Set();
    const results = [];
    for (const s of studies) {
      const trait = s.diseaseTrait?.trait;
      if (!trait || seenTraits.has(trait)) continue;
      seenTraits.add(trait);
      results.push({
        trait,
        studyAccession: s.accessionId || null,
        publicationYear: s.publicationInfo?.publicationDate?.slice(0, 4) || null,
        sampleSize: s.initialSampleSize || null,
        url: s.accessionId ? `https://www.ebi.ac.uk/gwas/studies/${s.accessionId}` : null
      });
      if (results.length >= 6) break;
    }

    return results;
  } catch (error) {
    console.warn(`[fetchGWASAssociations] Failed to fetch live GWAS Catalog data:`, error);
    return [];
  }
};

// fetchDrugTrialSuccessRates - queries ClinicalTrials.gov for studies of a drug; returns null when unavailable
export const fetchDrugTrialSuccessRates = async (drugName) => {
  if (!drugName) return null;
  const cleanName = drugName.trim();

  try {
    const url = `${CLINICAL_TRIALS_BASE}?query.intr=${encodeURIComponent(cleanName)}&pageSize=100`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();
    const studies = data.studies || [];

    if (studies.length === 0) return null;

    let completed = 0;
    let terminated = 0;
    let withdrawn = 0;
    let ongoing = 0;
    const phases = { 'Phase 1': 0, 'Phase 2': 0, 'Phase 3': 0, 'Phase 4': 0, 'N/A': 0 };

    studies.forEach(s => {
      const status = s.protocolSection?.statusModule?.overallStatus || '';
      const phaseList = s.protocolSection?.designModule?.phases || [];

      if (status === 'COMPLETED') {
        completed++;
      } else if (status === 'TERMINATED') {
        terminated++;
      } else if (status === 'WITHDRAWN') {
        withdrawn++;
      } else {
        ongoing++;
      }

      if (phaseList.length > 0) {
        phaseList.forEach(p => {
          if (p.includes('PHASE1') || p.includes('Phase 1')) phases['Phase 1']++;
          else if (p.includes('PHASE2') || p.includes('Phase 2')) phases['Phase 2']++;
          else if (p.includes('PHASE3') || p.includes('Phase 3')) phases['Phase 3']++;
          else if (p.includes('PHASE4') || p.includes('Phase 4')) phases['Phase 4']++;
          else phases['N/A']++;
        });
      } else {
        phases['N/A']++;
      }
    });

    const successRate = studies.length > 0 ? Math.round((completed / studies.length) * 100) : 0;
    const terminationRate = studies.length > 0 ? Math.round((terminated / studies.length) * 100) : 0;

    return {
      total: studies.length,
      completed,
      terminated,
      withdrawn,
      ongoing,
      successRate,
      terminationRate,
      phases
    };
  } catch (error) {
    console.warn(`[fetchDrugTrialSuccessRates] Failed to fetch trial outcomes for ${drugName}:`, error);
    return null;
  }
};

// fetchProteinSubcellularAndConstraint - queries real UniProt metadata & domain/site features; never invents constraint values
export const fetchProteinSubcellularAndConstraint = async (uniprotId) => {
  if (!uniprotId) return null;
  const cleanId = uniprotId.trim();

  try {
    const url = `${UNIPROT_BASE}/${encodeURIComponent(cleanId)}.json`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await res.json();

    const geneName = data.genes?.[0]?.geneName?.value || '';
    const recName = data.proteinDescription?.recommendedName?.fullName?.value || '';
    const alternativeNames = data.proteinDescription?.alternativeNames?.map(n => n.fullName?.value).filter(Boolean) || [];

    const pdbCrossRefs = data.uniProtKBCrossReferences?.filter(ref => ref.database === 'PDB') || [];
    const pdbCount = pdbCrossRefs.length;

    const subLocComments = data.comments?.filter(c => c.commentType === 'SUBCELLULAR_LOCATION') || [];
    const locations = [];
    subLocComments.forEach(c => {
      if (c.subcellularLocations) {
        c.subcellularLocations.forEach(loc => {
          if (loc.location?.value && !locations.includes(loc.location.value)) {
            locations.push(loc.location.value);
          }
        });
      }
    });

    const funcComment = data.comments?.find(c => c.commentType === 'FUNCTION');
    const rawFunc = funcComment?.texts?.[0]?.value || '';
    const functionSummary = formatUniProtFunctionSummary(rawFunc, 320);

    const interestingTypes = new Set([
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
      'Modified residue',
      'Mutagenesis',
      'Disulfide bond',
    ]);

    const features = (data.features || [])
      .filter(f => interestingTypes.has(f.type) && f.location?.start?.value && f.location?.end?.value)
      .map(f => ({
        type: f.type,
        description: f.description || f.type,
        start: Number(f.location.start.value),
        end: Number(f.location.end.value),
      }));

    return {
      geneName,
      recommendedName: recName,
      synonyms: alternativeNames.slice(0, 3),
      locations: locations.slice(0, 4),
      functionSummary,
      pLI: null,
      loeuf: null,
      pdbCount,
      organism: data.organism?.scientificName || '',
      sequenceLength: data.sequence?.length || null,
      features,
    };
  } catch (error) {
    console.warn(`[fetchProteinSubcellularAndConstraint] Failed to fetch UniProt details for ${uniprotId}:`, error);
    return null;
  }
};

// fetchDrugMechanismAndStatus - queries ChEMBL and PubChem for mechanism, clinical phase, and factual summary
export const fetchDrugMechanismAndStatus = async (chemblId, fallbackName = '') => {
  if (!chemblId) return null;
  const cleanId = chemblId.trim();

  try {
    const molRes = await fetch(`${CHEMBL_BASE}/molecule/${encodeURIComponent(cleanId)}.json`);
    if (!molRes.ok) return null;
    const molData = await molRes.json();

    const parsedPhase = parseMaxPhase(molData.max_phase);
    const clinicalPhase = formatClinicalPhaseLabel(parsedPhase);
    const prefName = molData.pref_name ? formatHumanReadableDrugName(molData.pref_name) : (fallbackName ? formatHumanReadableDrugName(fallbackName) : null);
    const routes = [];
    if (molData.oral) routes.push('oral');
    if (molData.parenteral) routes.push('parenteral');
    if (molData.topical) routes.push('topical');

    const parentId = molData.molecule_hierarchy?.parent_chembl_id;
    const activeId = molData.molecule_hierarchy?.active_chembl_id;
    const lookupName = prefName || fallbackName || '';

    const [mechRes, pubchemDesc] = await Promise.all([
      fetch(`${CHEMBL_BASE}/mechanism.json?molecule_chembl_id=${encodeURIComponent(cleanId)}&format=json`).catch(() => null),
      lookupName ? fetchPubChemDescription(lookupName).catch(() => null) : Promise.resolve(null),
    ]);

    let actionType = null;
    let mechanismOfAction = null;
    const extractMechanism = (mechData) => {
      const mechanisms = mechData?.mechanisms || [];
      if (mechanisms.length > 0) {
        actionType = mechanisms[0].action_type || null;
        mechanismOfAction = mechanisms[0].mechanism_of_action
          ? sanitizeCopyDashes(mechanisms[0].mechanism_of_action)
          : null;
      }
    };

    if (mechRes && mechRes.ok) {
      extractMechanism(await mechRes.json());
    }

    // If salt/form record had no direct mechanism row, check parent or active ChEMBL ID
    if (!mechanismOfAction) {
      const altId = (parentId && parentId !== cleanId) ? parentId : ((activeId && activeId !== cleanId) ? activeId : null);
      if (altId) {
        const altMechRes = await fetch(`${CHEMBL_BASE}/mechanism.json?molecule_chembl_id=${encodeURIComponent(altId)}&format=json`).catch(() => null);
        if (altMechRes && altMechRes.ok) {
          extractMechanism(await altMechRes.json());
        }
      }
    }

    const descriptionSummary = buildDrugSummarySentence({
      moleculeType: molData.molecule_type || null,
      clinicalPhase,
      maxPhase: parsedPhase,
      firstApproval: molData.first_approval || null,
      routes,
      mechanismOfAction,
      pubchemDescription: pubchemDesc?.description || null,
    });

    return {
      prefName,
      moleculeType: molData.molecule_type || null,
      clinicalPhase,
      maxPhase: parsedPhase,
      firstApproval: molData.first_approval || null,
      routes,
      actionType,
      mechanismOfAction: mechanismOfAction
        ? trimToSentence(mechanismOfAction, 180)
        : null,
      pubchemDescription: pubchemDesc?.description || null,
      pubchemSource: pubchemDesc?.source || null,
      descriptionSummary: descriptionSummary || null,
    };
  } catch (error) {
    console.warn(`[fetchDrugMechanismAndStatus] Failed to fetch ChEMBL mechanisms for ${chemblId}:`, error);
    return null;
  }
};

// fetchTrialDetails - fetches real ClinicalTrials.gov metadata for a trial detail view or reload
export const fetchTrialDetails = async (nctId) => {
  if (!nctId) return null;
  const cleanId = nctId.trim();

  try {
    const res = await fetch(`${CLINICAL_TRIALS_BASE}/${encodeURIComponent(cleanId)}`);
    if (!res.ok) return null;
    const data = await res.json();
    const ps = data.protocolSection || {};
    const briefTitle = ps.identificationModule?.briefTitle || '';
    const officialTitle = ps.identificationModule?.officialTitle || '';
    const rawOverallStatus = ps.statusModule?.overallStatus || '';
    const overallStatus = rawOverallStatus ? formatTrialStatus(rawOverallStatus) : '';
    const rawPhases = ps.designModule?.phases || [];
    const phaseLabel = rawPhases.length > 0 ? formatTrialPhase(rawPhases) : 'Not Applicable';
    const sponsor = ps.sponsorCollaboratorsModule?.leadSponsor?.name || '';
    const briefSummary = ps.descriptionModule?.briefSummary || '';
    const conditions = (ps.conditionsModule?.conditions || []).map(sanitizeCopyDashes).filter(Boolean);
    const countries = Array.from(
      new Set((ps.contactsLocationsModule?.locations || []).map(l => sanitizeCopyDashes(l.country)).filter(Boolean))
    );

    return {
      briefTitle: sanitizeCopyDashes(briefTitle),
      officialTitle: sanitizeCopyDashes(officialTitle),
      overallStatus,
      phaseLabel,
      sponsor: sanitizeCopyDashes(sponsor),
      briefSummary: trimToSentence(briefSummary, 280),
      conditions,
      countries
    };
  } catch (error) {
    console.warn(`[fetchTrialDetails] Failed to fetch trial details for ${nctId}:`, error);
    return null;
  }
};

// Query real ChEMBL bioactivity assays against key human safety off-targets
const SAFETY_PANEL_TARGETS = [
  { targetId: 'CHEMBL240', name: 'hERG (K+ Channel)', gene: 'KCNH2' },
  { targetId: 'CHEMBL340', name: 'CYP3A4 Isozyme', gene: 'CYP3A4' },
  { targetId: 'CHEMBL289', name: 'CYP2D6 Isozyme', gene: 'CYP2D6' },
  { targetId: 'CHEMBL221', name: 'COX-1 Isoform', gene: 'PTGS1' },
  { targetId: 'CHEMBL203', name: 'EGFR Kinase Domain', gene: 'EGFR' },
];

export const fetchChEMBLOffTargetPanel = async (chemblId) => {
  if (!chemblId || !String(chemblId).toUpperCase().startsWith('CHEMBL')) return [];
  try {
    const targetIds = SAFETY_PANEL_TARGETS.map(t => t.targetId).join(',');
    const url = `${CHEMBL_BASE}/activity.json?molecule_chembl_id=${encodeURIComponent(chemblId)}&target_chembl_id__in=${targetIds}&limit=50&format=json`;
    const res = await fetch(url);
    if (!res.ok) return [];
    const data = await res.json();
    const activities = data.activities || [];
    if (activities.length === 0) return [];

    return SAFETY_PANEL_TARGETS.map(panelTarget => {
      const matched = activities.filter(
        a => a.target_chembl_id === panelTarget.targetId && a.standard_value && a.standard_type
      );
      if (matched.length === 0) return null;
      const first = matched[0];
      return {
        target: panelTarget.name,
        gene: panelTarget.gene,
        targetId: panelTarget.targetId,
        standardType: first.standard_type,
        relation: first.standard_relation || '=',
        value: first.standard_value,
        units: first.standard_units || '',
        assayCount: matched.length
      };
    }).filter(Boolean);
  } catch (error) {
    console.warn(`[fetchChEMBLOffTargetPanel] Failed for ${chemblId}:`, error);
    return [];
  }
};

// Unified entity metadata loader for detail view & hash reload
export const fetchEntitySummary = async (item) => {
  if (!item || !item.id) return null;
  const type = normalizeEntityType(item.type, item.id);
  if (type === 'Protein') {
    return fetchProteinSubcellularAndConstraint(item.id);
  }
  if (type === 'Clinical Trial') {
    return fetchTrialDetails(item.id);
  }
  return fetchDrugMechanismAndStatus(item.id, item.name);
};
