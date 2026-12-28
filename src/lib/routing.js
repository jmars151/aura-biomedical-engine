export const VALID_VIEWS = [
  'dashboard',
  'library',
  'blast',
  'trials',
  'editor',
  'crispr',
  'patents',
  'settings',
  'contact',
];

const UNIPROT_ACCESSION_RE =
  /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9](?:[A-Z][A-Z0-9]{2}[0-9]){1,2})$/i;

export function safeDecodeSegment(value) {
  if (typeof value !== 'string') return '';
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export function isTrialTypeOrId(type = '', id = '') {
  const t = String(type || '').trim().toLowerCase();
  const cleanId = String(id || '').trim().toUpperCase();
  return (
    t === 'clinical trial' ||
    t === 'clinical-trial' ||
    t === 'trial' ||
    t === 'study' ||
    cleanId.startsWith('NCT')
  );
}

export function isProteinTypeOrId(type = '', id = '') {
  const t = String(type || '').trim().toLowerCase();
  const cleanId = String(id || '').trim();
  return t === 'protein' || UNIPROT_ACCESSION_RE.test(cleanId);
}

/**
 * Normalize an entity's display type so it is always human-readable
 * and never contains a slash (e.g. "Drug/Compound" -> "Drug").
 */
export function normalizeEntityType(rawType, id = '') {
  if (isTrialTypeOrId(rawType, id)) return 'Clinical Trial';
  if (isProteinTypeOrId(rawType, id)) return 'Protein';

  const t = String(rawType || '').trim().toLowerCase();
  if (t === 'small molecule' || t === 'small-molecule') return 'Small molecule';
  if (
    t === 'drug/compound' ||
    t === 'drug' ||
    t === 'compound' ||
    t === 'molecule' ||
    String(id || '').trim().toUpperCase().startsWith('CHEMBL')
  ) {
    return 'Drug';
  }

  const sanitized = String(rawType || 'Drug').replace(/\//g, ' ').trim();
  return sanitized || 'Drug';
}

export function entityTypeToSlug(type, id = '') {
  const normalized = normalizeEntityType(type, id);
  if (normalized === 'Protein') return 'protein';
  if (normalized === 'Clinical Trial') return 'trial';
  if (normalized === 'Small molecule') return 'small-molecule';
  return 'drug';
}

export function slugToEntityType(slug, id = '') {
  const decoded = safeDecodeSegment(slug).trim().toLowerCase();
  if (decoded === 'protein') return 'Protein';
  if (decoded === 'trial' || decoded === 'clinical-trial' || decoded === 'clinical trial' || decoded === 'study') {
    return 'Clinical Trial';
  }
  if (decoded === 'small-molecule' || decoded === 'small molecule') {
    return 'Small molecule';
  }
  if (decoded === 'drug' || decoded === 'compound' || decoded === 'drug/compound') {
    return 'Drug';
  }
  return normalizeEntityType(decoded, id);
}

export function buildRouteHash({ activeView = 'dashboard', showComparison = false, selectedItem = null }) {
  if (selectedItem && selectedItem.id) {
    const slug = entityTypeToSlug(selectedItem.type, selectedItem.id);
    const idPart = encodeURIComponent(String(selectedItem.id));
    const namePart = encodeURIComponent(String(selectedItem.name || selectedItem.id));
    return `detail/${slug}/${idPart}/${namePart}`;
  }
  if (activeView === 'dashboard' && showComparison) {
    return 'compare';
  }
  if (VALID_VIEWS.includes(activeView)) {
    return activeView;
  }
  return 'dashboard';
}

export function parseRouteHash(rawHash = '') {
  const hash = String(rawHash || '').replace(/^#\/?/, '').trim();
  if (!hash || hash === 'dashboard') {
    return { activeView: 'dashboard', showComparison: false, selectedItem: null };
  }
  if (hash === 'compare') {
    return { activeView: 'dashboard', showComparison: true, selectedItem: null };
  }
  if (VALID_VIEWS.includes(hash)) {
    return { activeView: hash, showComparison: false, selectedItem: null };
  }
  if (hash.startsWith('detail/')) {
    const parts = hash.split('/').filter(Boolean);
    // Recover legacy broken hashes like detail/Drug/Compound/CHEMBL25/Aspirin
    if (parts.length >= 5 && parts[1].toLowerCase() === 'drug' && parts[2].toLowerCase() === 'compound') {
      const id = safeDecodeSegment(parts[3]);
      const name = safeDecodeSegment(parts.slice(4).join('/')) || id;
      return {
        activeView: 'dashboard',
        showComparison: false,
        selectedItem: {
          type: 'Drug',
          id,
          name,
          details: '',
          status: '',
        },
      };
    }

    if (parts.length >= 4) {
      const rawSlug = parts[1];
      const id = safeDecodeSegment(parts[2]);
      const name = safeDecodeSegment(parts.slice(3).join('/')) || id;
      const type = slugToEntityType(rawSlug, id);
      return {
        activeView: 'dashboard',
        showComparison: false,
        selectedItem: {
          type,
          id,
          name,
          details: '',
          status: '',
        },
      };
    }
  }
  return { activeView: 'dashboard', showComparison: false, selectedItem: null };
}
