import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import indexCss from './index.css?raw';
import appCss from './App.css?raw';
import appJsx from './App.jsx?raw';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  VALID_VIEWS,
  buildRouteHash,
  normalizeEntityType,
  parseRouteHash,
} from './lib/routing';
import { buildEntityDigest, evaluateLipinski } from './lib/digest';
import {
  formatTrialPhase,
  formatTrialStatus,
  getTrialStatusBadgeClass,
} from './lib/trialFormat';
import {
  buildDrugSummarySentence,
  fetchDrugMechanismAndStatus,
  fetchDrugTrialSuccessRates,
  fetchEnsemblGenomics,
  fetchEuropePMCPublications,
  fetchFDASafetyData,
  fetchGTExExpression,
  fetchGWASAssociations,
  fetchLiveDatabaseStats,
  fetchLiveMetrics,
  fetchProteinSubcellularAndConstraint,
  fetchPubChemData,
  fetchReactomePathways,
  formatClinicalPhaseLabel,
  formatHumanReadableDrugName,
  formatUniProtFunctionSummary,
  getFallbackMetrics,
  parseMaxPhase,
} from './api';
import CRISPRGuideDesigner from './CRISPRGuideDesigner';
import ChemicalStructureEditor from './ChemicalStructureEditor';
import LoginScreen from './LoginScreen';
import App from './App';
import { GUEST_USER } from './auth/guestUser';
import { persistUser, clearPersistedUser } from './auth/session';

describe('Name and type routing + hash restore', () => {
  it('never allows a slash in normalized entity types or detail hashes', () => {
    expect(normalizeEntityType('Drug/Compound', 'CHEMBL25')).toBe('Drug');
    expect(normalizeEntityType('Small molecule', 'CHEMBL25')).toBe('Small molecule');
    expect(normalizeEntityType('Protein', 'P38398')).toBe('Protein');
    expect(normalizeEntityType('Clinical Trial', 'NCT00868335')).toBe('Clinical Trial');

    const aspirinHash = buildRouteHash({
      activeView: 'dashboard',
      showComparison: false,
      selectedItem: { type: 'Drug/Compound', id: 'CHEMBL25', name: 'Aspirin' },
    });

    expect(aspirinHash).toBe('detail/drug/CHEMBL25/Aspirin');
    expect(aspirinHash.split('/')).toHaveLength(4);

    const restored = parseRouteHash(`#${aspirinHash}`);
    expect(restored.selectedItem).toMatchObject({
      type: 'Drug',
      id: 'CHEMBL25',
      name: 'Aspirin',
    });
    expect(restored.selectedItem.name).not.toBe('CHEMBL25');
    expect(restored.selectedItem.details).toBe('');
  });

  it('recovers legacy broken Drug/Compound hashes safely', () => {
    const recovered = parseRouteHash('#detail/Drug/Compound/CHEMBL25/Aspirin');
    expect(recovered.selectedItem).toMatchObject({
      type: 'Drug',
      id: 'CHEMBL25',
      name: 'Aspirin',
    });
  });

  it('encodes and restores proteins, trials, and special characters in names', () => {
    const proteinHash = buildRouteHash({
      selectedItem: { type: 'Protein', id: 'P38398', name: 'BRCA1' },
    });
    expect(parseRouteHash(`#${proteinHash}`).selectedItem).toMatchObject({
      type: 'Protein',
      id: 'P38398',
      name: 'BRCA1',
    });

    const trialHash = buildRouteHash({
      selectedItem: {
        type: 'Clinical Trial',
        id: 'NCT00868335',
        name: 'Phase II Study of Drug A/B in NSCLC',
      },
    });
    expect(parseRouteHash(`#${trialHash}`).selectedItem).toMatchObject({
      type: 'Clinical Trial',
      id: 'NCT00868335',
      name: 'Phase II Study of Drug A/B in NSCLC',
    });
  });

  it('restores every top-level view hash including blast, editor, crispr, and patents', () => {
    for (const view of VALID_VIEWS) {
      const hash = buildRouteHash({ activeView: view });
      expect(hash).toBe(view);
      const parsed = parseRouteHash(`#${hash}`);
      expect(parsed.activeView).toBe(view);
      expect(parsed.selectedItem).toBeNull();
    }

    expect(parseRouteHash('#compare')).toEqual({
      activeView: 'dashboard',
      showComparison: true,
      selectedItem: null,
    });
  });
});

describe('Factual database digest (no invented scores or drug claims on proteins)', () => {
  it('never puts drug claims on proteins and plainly states when ChEMBL activity is missing', () => {
    const digest = buildEntityDigest({
      item: { type: 'Protein', id: 'P38398', name: 'BRCA1', details: '' },
      metrics: getFallbackMetrics({ type: 'Protein', id: 'P38398', name: 'BRCA1' }),
      entityMeta: {
        recommendedName: 'Breast cancer type 1 susceptibility protein',
        functionSummary: 'E3 ubiquitin-protein ligase involved in DNA repair.',
        locations: ['Nucleus'],
        pdbCount: 42,
      },
    });

    const allText = [digest.title, digest.subtitle, digest.statusTag, ...digest.cards.map(c => c.text)].join(' ');
    expect(allText).not.toMatch(/lipinski/i);
    expect(allText).not.toMatch(/oral bioavailability/i);
    expect(allText).not.toMatch(/lipophilicity/i);
    expect(allText).not.toMatch(/AI SCORE/i);
    expect(allText).not.toMatch(/Low Risk|Moderate Risk|Elevated Risk/i);
    expect(allText).toContain('No ChEMBL activity data is available for this protein.');
    expect(allText).toContain('42 experimental PDB structures');
  });

  it('builds factual drug digest from real PubChem and ChEMBL data without inventing bioavailability', () => {
    const digest = buildEntityDigest({
      item: { type: 'Drug', id: 'CHEMBL25', name: 'Aspirin' },
      metrics: { label1: 'IC50', value1: '12.0 nM', label2: 'Ki', value2: 'N/A', label3: 'Efficiency', value3: 'N/A', available: true },
      entityMeta: { moleculeType: 'Small molecule', clinicalPhase: 'Approved (Phase IV)', mechanismOfAction: 'Cyclooxygenase inhibitor' },
      pubChemData: { weight: 180.16, logP: 1.19, donors: 1, acceptors: 3 },
    });

    const allText = [digest.title, digest.subtitle, digest.statusTag, ...digest.cards.map(c => c.text)].join(' ');
    expect(allText).toContain('Cyclooxygenase inhibitor');
    expect(allText).toContain('4/4 Lipinski Rule of Five criteria met');
    expect(allText).not.toMatch(/high oral bioavailability/i);
    expect(allText).not.toMatch(/AI SCORE/i);
  });

  it('computes Lipinski criteria accurately including failures', () => {
    const pass = evaluateLipinski({ weight: 180.16, logP: 1.19, donors: 1, acceptors: 3 });
    expect(pass.passedCount).toBe(4);
    expect(pass.allPassed).toBe(true);

    const fail = evaluateLipinski({ weight: 650, logP: 6.2, donors: 7, acceptors: 12 });
    expect(fail.passedCount).toBe(0);
    expect(fail.allPassed).toBe(false);
  });

  it('formats UniProt function text without truncating PubMed IDs mid-token', () => {
    const brca1Raw =
      "E3 ubiquitin-protein ligase that specifically mediates the formation of 'Lys-6'-linked polyubiquitin chains and plays a central role in DNA repair by facilitating cellular responses to DNA damage (PubMed:10500182, PubMed:12887909, PubMed:12890688, PubMed:14976165, PubMed:16818604, PubMed:17525340, PubMed:19261748). It acts together with BARD1.";
    const formatted = formatUniProtFunctionSummary(brca1Raw, 320);
    expect(formatted).not.toMatch(/PubMed:\.\.\./);
    expect(formatted).toContain('PubMed:10500182');
    expect(formatted).toContain('PubMed:12887909');
    expect(formatted).toContain('and 5 more');
    expect(formatted).not.toMatch(/[—–]/);
  });

  it('formats drug names, string max_phase values, and factual compound summaries cleanly', () => {
    expect(formatHumanReadableDrugName('ASPIRIN')).toBe('Aspirin');
    expect(formatHumanReadableDrugName('INSULIN HUMAN')).toBe('Insulin human');
    expect(formatHumanReadableDrugName('CHEMBL25')).toBe('CHEMBL25');

    expect(parseMaxPhase('4.0')).toBe(4);
    expect(formatClinicalPhaseLabel(parseMaxPhase('4.0'))).toBe('Approved (Phase IV)');

    const aspirinSummary = buildDrugSummarySentence({
      moleculeType: 'Small molecule',
      clinicalPhase: 'Approved (Phase IV)',
      maxPhase: 4,
      firstApproval: 1950,
      routes: ['oral'],
      mechanismOfAction: 'Cyclooxygenase inhibitor',
      pubchemDescription: 'Acetylsalicylic acid is a member of the class of benzoic acids.',
    });
    expect(aspirinSummary).toContain('Approved small molecule (first approved 1950, oral).');
    expect(aspirinSummary).toContain('Mechanism of action: Cyclooxygenase inhibitor.');
    expect(aspirinSummary).toContain('Acetylsalicylic acid');
    expect(aspirinSummary).not.toContain('Max Phase 4.0');

    const minimalSummary = buildDrugSummarySentence({
      moleculeType: 'Small molecule',
      clinicalPhase: 'Approved (Phase IV)',
      maxPhase: 4,
    });
    expect(minimalSummary).toBe('Approved small molecule.');
  });
});

describe('API fallbacks never invent scientific numbers', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('getFallbackMetrics returns N/A values for drugs, proteins, and trials', () => {
    const drug = getFallbackMetrics({ type: 'Drug', id: 'CHEMBL25', name: 'Aspirin' });
    expect(drug.value1).toBe('N/A');
    expect(drug.value2).toBe('N/A');
    expect(drug.value3).toBe('N/A');
    expect(drug.available).toBe(false);

    const protein = getFallbackMetrics({ type: 'Protein', id: 'P38398', name: 'BRCA1' });
    expect(protein.value1).toBe('N/A');
    expect(protein.value2).toBe('N/A');
    expect(protein.value3).toBe('N/A');

    const trial = getFallbackMetrics({ type: 'Clinical Trial', id: 'NCT00868335', name: 'Study' });
    expect(trial.value1).toBe('N/A');
    expect(trial.value2).toBe('N/A');
    expect(trial.value3).toBe('N/A');
  });

  it('returns null or empty when live endpoints fail instead of fake numbers', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network offline'));

    const stats = await fetchLiveDatabaseStats();
    expect(stats.trials).toBeNull();
    expect(stats.molecules).toBeNull();
    expect(stats.live).toBe(false);

    const metrics = await fetchLiveMetrics({ type: 'Drug', id: 'CHEMBL25', name: 'Aspirin' });
    expect(metrics.value1).toBe('N/A');

    expect(await fetchFDASafetyData('Aspirin')).toBeNull();
    expect(await fetchPubChemData('Aspirin')).toBeNull();
    expect(await fetchReactomePathways('P38398')).toEqual([]);
    expect(await fetchEuropePMCPublications('BRCA1')).toEqual([]);
    expect(await fetchEnsemblGenomics('BRCA1')).toBeNull();
    expect(await fetchGTExExpression('BRCA1')).toEqual([]);
    expect(await fetchGWASAssociations('BRCA1')).toEqual([]);
    expect(await fetchDrugTrialSuccessRates('Aspirin')).toBeNull();
    expect(await fetchProteinSubcellularAndConstraint('P38398')).toBeNull();
    expect(await fetchDrugMechanismAndStatus('CHEMBL25')).toBeNull();
  });

  it('GWAS live success path does not attach fake rsIDs or fake Pathogenic labels', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        _embedded: {
          studies: [
            {
              accessionId: 'GCST001234',
              diseaseTrait: { trait: 'Breast carcinoma' },
              publicationInfo: { publicationDate: '2024-06-15' },
              initialSampleSize: '10,000 cases',
            },
          ],
        },
      }),
    });

    const rows = await fetchGWASAssociations('BRCA1');
    expect(rows).toHaveLength(1);
    expect(rows[0].trait).toBe('Breast carcinoma');
    expect(rows[0].studyAccession).toBe('GCST001234');
    expect(rows[0].variantId).toBeUndefined();
    expect(rows[0].significance).toBeUndefined();
  });
});

describe('Tool components and App integration honesty', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    clearPersistedUser();
    window.location.hash = '';
    globalThis.fetch = vi.fn().mockRejectedValue(new Error('offline in test'));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    localStorage.clear();
    clearPersistedUser();
    window.location.hash = '';
  });

  it('CRISPRGuideDesigner labels GC honestly and does not fabricate Specificity scores', () => {
    render(<CRISPRGuideDesigner />);
    expect(screen.queryByText(/Specificity:/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/GC Estimate:/i).length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/[—–]/);
  });

  it('ChemicalStructureEditor computes Lipinski without claiming oral bioavailability as a fact', () => {
    render(<ChemicalStructureEditor />);
    expect(screen.queryByText(/Suitable oral bioavailability profile/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Lipinski Rule of Five: PASS \(4\/4\)/i)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/[—–]/);
  });

  it('LoginScreen shows offline retry banner while keeping Guest available and has no em/en dashes', () => {
    const onRetry = vi.fn();
    render(
      <LoginScreen
        offline
        onRetryConnection={onRetry}
        onGoogleSignIn={() => {}}
        onGuestContinue={() => {}}
        onEmailSignIn={(e) => e.preventDefault()}
      />
    );
    expect(screen.getByTestId('login-protein-backdrop')).toBeInTheDocument();
    expect(screen.getByTestId('offline-login-banner')).toBeInTheDocument();
    expect(screen.getByTestId('guest-continue-btn')).toBeEnabled();
    expect(document.body.textContent).not.toMatch(/[—–]/);
  });

  it('App strips legacy simulated pending jobs, starts at 0 pending, and restores hash views on reload', async () => {
    persistUser(GUEST_USER);
    localStorage.setItem(
      `aura_user_data_${GUEST_USER.email}`,
      JSON.stringify({
        libraryItems: [],
        glassmorphismIntensity: 80,
        darkMode: true,
        pendingAnalyses: [
          { id: 'PA-001', title: 'Fake simulated job', category: 'Drug Validation', status: 'simulating' },
        ],
        notifications: [],
      })
    );

    window.location.hash = '#dashboard';
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Pending Analysis')).toBeInTheDocument();
    });

    // Pending Analysis should be 0, never 15 or the stripped fake job
    const pendingCard = screen.getByText('Pending Analysis').closest('.stat-card');
    expect(pendingCard).toHaveTextContent('0');

    fireEvent.click(pendingCard);
    await waitFor(() => {
      expect(screen.getByText(/No active analysis jobs/i)).toBeInTheDocument();
    });
  });

  it('App restores #crispr and #detail/drug/CHEMBL25/Aspirin cleanly on reload', async () => {
    persistUser(GUEST_USER);
    window.location.hash = '#crispr';
    const { unmount } = render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/CRISPR gRNA Spacer Finder/i)).toBeInTheDocument();
    });
    expect(window.location.hash).toBe('#crispr');
    unmount();

    window.location.hash = '#detail/drug/CHEMBL25/Aspirin';
    render(<App />);

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Aspirin' })).toBeInTheDocument();
    });
    expect(screen.getByText('CHEMBL25')).toBeInTheDocument();
    expect(screen.queryByText(/Therapeutic compound details/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/AI SCORE/i)).not.toBeInTheDocument();
  });
});

describe('Human-readable Clinical Trial phase and status formatting', () => {
  it('formats all raw ClinicalTrials.gov phase enums without underscores or em/en dashes', () => {
    expect(formatTrialPhase('EARLY_PHASE1')).toBe('Early Phase 1');
    expect(formatTrialPhase('PHASE1')).toBe('Phase 1');
    expect(formatTrialPhase('PHASE2')).toBe('Phase 2');
    expect(formatTrialPhase('PHASE3')).toBe('Phase 3');
    expect(formatTrialPhase('PHASE4')).toBe('Phase 4');
    expect(formatTrialPhase(['PHASE1', 'PHASE2'])).toBe('Phase 1 / Phase 2');
    expect(formatTrialPhase('PHASE2/PHASE3')).toBe('Phase 2 / Phase 3');
    expect(formatTrialPhase('NA')).toBe('Not Applicable');
    expect(formatTrialPhase('N/A')).toBe('Not Applicable');
    expect(formatTrialPhase([])).toBe('Not Applicable');
    expect(formatTrialPhase('Phase 2')).toBe('Phase 2');
  });

  it('formats all raw ClinicalTrials.gov status enums cleanly with badge classes', () => {
    const cases = [
      ['ACTIVE_NOT_RECRUITING', 'Active, Not Recruiting', 'active'],
      ['RECRUITING', 'Recruiting', 'recruiting'],
      ['COMPLETED', 'Completed', 'completed'],
      ['WITHDRAWN', 'Withdrawn', 'terminated'],
      ['TERMINATED', 'Terminated', 'terminated'],
      ['NOT_YET_RECRUITING', 'Not Yet Recruiting', 'active'],
      ['ENROLLING_BY_INVITATION', 'Enrolling by Invitation', 'recruiting'],
      ['SUSPENDED', 'Suspended', 'terminated'],
      ['UNKNOWN', 'Unknown', 'neutral'],
    ];

    for (const [raw, expectedLabel, expectedClass] of cases) {
      const label = formatTrialStatus(raw);
      expect(label).toBe(expectedLabel);
      expect(label).not.toContain('_');
      expect(label).not.toMatch(/[—–]/);
      expect(formatTrialStatus(label)).toBe(expectedLabel);
      expect(getTrialStatusBadgeClass(raw)).toBe(expectedClass);
      expect(getTrialStatusBadgeClass(label)).toBe(expectedClass);
    }
  });

  it('formats clinical trial digest summaries with human-readable status and phase', () => {
    const digest = buildEntityDigest({
      item: { type: 'Clinical Trial', id: 'NCT01234567', name: 'Test Oncology Trial' },
      metrics: {
        label1: 'Enrollment', value1: '120 (actual)',
        label2: 'Phase', value2: 'EARLY_PHASE1',
        label3: 'Completion', value3: '2027-06',
        available: true,
      },
      entityMeta: {
        briefTitle: 'Test Oncology Trial',
        sponsor: 'National Cancer Institute',
        overallStatus: 'ACTIVE_NOT_RECRUITING',
        conditions: ['Melanoma'],
        countries: ['United States'],
      },
    });

    const allText = [digest.title, digest.subtitle, digest.statusTag, ...digest.cards.map(c => c.text)].join(' ');
    expect(allText).toContain('Active, Not Recruiting');
    expect(allText).toContain('Early Phase 1');
    expect(allText).not.toContain('ACTIVE_NOT_RECRUITING');
    expect(allText).not.toContain('EARLY_PHASE1');
    expect(allText).not.toMatch(/[—–]/);
  });
});

describe('Theme contrast, opaque sticky headers, and responsive trials table', () => {
  it('defines high-contrast light mode logo gradient and fully opaque headers in index.css', () => {
    // Fully opaque solid hex headers (no rgba bleed-through)
    expect(indexCss).toMatch(/--bg-header:\s*#[0-9a-fA-F]{6};/);
    expect(indexCss).toMatch(/--bg-mobile-header:\s*#[0-9a-fA-F]{6};/);
    const lightBlock = indexCss.slice(indexCss.indexOf('body:not(.dark-theme)'));
    expect(lightBlock).toMatch(/--bg-header:\s*#[0-9a-fA-F]{6};/);
    expect(lightBlock).toMatch(/--bg-mobile-header:\s*#[0-9a-fA-F]{6};/);
    expect(lightBlock).toMatch(/--logo-text-gradient:\s*linear-gradient\([^)]*#1e1b4b/i);

    // Logo wordmark uses the theme-aware CSS variable everywhere (not hardcoded #fff)
    expect(appCss).toContain('background: var(--logo-text-gradient);');
    expect(appCss).not.toContain('linear-gradient(135deg, #fff 0%, #a78bfa 100%)');
  });

  it('provides stacked responsive card layout labels for all Clinical Trials columns', () => {
    for (const label of ['NCT ID', 'Brief Title', 'Status', 'Phase', 'Sponsor']) {
      expect(appJsx).toContain(`data-label="${label}"`);
    }
    expect(appCss).toContain('content: attr(data-label);');
    expect(appCss).toContain('.trials-table td.trial-status');
    expect(appCss).toContain('.trials-table td.trial-phase');
  });
});
