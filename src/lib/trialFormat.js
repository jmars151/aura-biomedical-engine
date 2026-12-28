/**
 * Clean human-readable formatting for ClinicalTrials.gov v2 enum values.
 * Produces zero underscores and zero em/en dashes.
 */

const PHASE_LABELS = {
  EARLY_PHASE1: 'Early Phase 1',
  EARLY_PHASE_1: 'Early Phase 1',
  PHASE1: 'Phase 1',
  PHASE_1: 'Phase 1',
  PHASE2: 'Phase 2',
  PHASE_2: 'Phase 2',
  PHASE3: 'Phase 3',
  PHASE_3: 'Phase 3',
  PHASE4: 'Phase 4',
  PHASE_4: 'Phase 4',
  NA: 'Not Applicable',
  NOT_APPLICABLE: 'Not Applicable',
};

const STATUS_LABELS = {
  ACTIVE_NOT_RECRUITING: 'Active, Not Recruiting',
  COMPLETED: 'Completed',
  ENROLLING_BY_INVITATION: 'Enrolling by Invitation',
  NOT_YET_RECRUITING: 'Not Yet Recruiting',
  RECRUITING: 'Recruiting',
  SUSPENDED: 'Suspended',
  TERMINATED: 'Terminated',
  WITHDRAWN: 'Withdrawn',
  AVAILABLE: 'Available',
  NO_LONGER_AVAILABLE: 'No Longer Available',
  TEMPORARILY_NOT_AVAILABLE: 'Temporarily Not Available',
  APPROVED_FOR_MARKETING: 'Approved for Marketing',
  WITHHELD: 'Withheld',
  UNKNOWN: 'Unknown',
};

const SMALL_WORDS = new Set(['by', 'for', 'of', 'in', 'to', 'and', 'or', 'on', 'at']);

function stripDashes(text) {
  return String(text || '')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function titleCaseEnum(raw) {
  const cleaned = stripDashes(raw).replace(/_+/g, ' ').trim();
  if (!cleaned) return '';
  return cleaned
    .split(/\s+/)
    .map((word, idx) => {
      const lower = word.toLowerCase();
      if (idx > 0 && SMALL_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
}

function formatSinglePhase(raw) {
  const cleaned = stripDashes(raw);
  if (!cleaned) return '';
  const key = cleaned.toUpperCase().replace(/[\s-]+/g, '_');
  if (PHASE_LABELS[key]) return PHASE_LABELS[key];
  if (cleaned.toUpperCase() === 'N/A') return 'Not Applicable';

  // Already formatted readable phase (e.g. "Early Phase 1", "Phase 2", "Not Applicable")
  if (/^(Early\s+)?Phase\s+[1-4]$/i.test(cleaned)) {
    return titleCaseEnum(cleaned);
  }
  if (/^Not\s+Applicable$/i.test(cleaned)) {
    return 'Not Applicable';
  }
  if (cleaned.includes('_') || cleaned === cleaned.toUpperCase()) {
    return titleCaseEnum(cleaned);
  }
  return cleaned;
}

/**
 * Format a ClinicalTrials.gov phase string or array of phase strings
 * into clean human-readable English (e.g., "EARLY_PHASE1" -> "Early Phase 1",
 * ["PHASE1", "PHASE2"] -> "Phase 1 / Phase 2", "NA" -> "Not Applicable").
 */
export function formatTrialPhase(rawPhase) {
  if (Array.isArray(rawPhase)) {
    const formatted = Array.from(
      new Set(rawPhase.map(formatSinglePhase).filter(Boolean))
    );
    return formatted.length > 0 ? formatted.join(' / ') : 'Not Applicable';
  }

  const cleaned = stripDashes(rawPhase);
  if (!cleaned) return 'Not Applicable';

  // Handle combined values like "PHASE1/PHASE2" or "PHASE1, PHASE2"
  if (cleaned.includes('/') || cleaned.includes(',')) {
    // Keep "N/A" as a single token instead of splitting on "/"
    if (cleaned.toUpperCase() === 'N/A') return 'Not Applicable';
    const parts = cleaned
      .split(/[/,]/)
      .map((part) => formatSinglePhase(part))
      .filter(Boolean);
    const unique = Array.from(new Set(parts));
    return unique.length > 0 ? unique.join(' / ') : 'Not Applicable';
  }

  return formatSinglePhase(cleaned) || 'Not Applicable';
}

/**
 * Format a ClinicalTrials.gov overallStatus enum string into clean readable English
 * (e.g., "ACTIVE_NOT_RECRUITING" -> "Active, Not Recruiting", "RECRUITING" -> "Recruiting").
 */
export function formatTrialStatus(rawStatus) {
  const cleaned = stripDashes(rawStatus);
  if (!cleaned) return 'Unknown';

  const key = cleaned.toUpperCase().replace(/[\s,-]+/g, '_').replace(/_+/g, '_');
  if (STATUS_LABELS[key]) return STATUS_LABELS[key];

  // If already clean mixed-case text with no underscores, preserve it
  if (!cleaned.includes('_') && cleaned !== cleaned.toUpperCase()) {
    return cleaned;
  }

  return titleCaseEnum(cleaned) || 'Unknown';
}

/**
 * Map either a raw or formatted clinical trial status to a CSS badge class.
 */
export function getTrialStatusBadgeClass(rawStatus) {
  const normalized = stripDashes(rawStatus)
    .toUpperCase()
    .replace(/[\s,-]+/g, '_');

  if (normalized === 'RECRUITING' || normalized === 'ENROLLING_BY_INVITATION') {
    return 'recruiting';
  }
  if (
    normalized === 'ACTIVE_NOT_RECRUITING' ||
    normalized === 'NOT_YET_RECRUITING' ||
    normalized === 'AVAILABLE'
  ) {
    return 'active';
  }
  if (normalized === 'COMPLETED' || normalized === 'APPROVED_FOR_MARKETING') {
    return 'completed';
  }
  if (
    normalized === 'TERMINATED' ||
    normalized === 'WITHDRAWN' ||
    normalized === 'SUSPENDED' ||
    normalized === 'NO_LONGER_AVAILABLE' ||
    normalized === 'TEMPORARILY_NOT_AVAILABLE'
  ) {
    return 'terminated';
  }
  return 'neutral';
}
