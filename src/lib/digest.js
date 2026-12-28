import { isProteinTypeOrId, isTrialTypeOrId, normalizeEntityType } from './routing';
import { formatTrialPhase, formatTrialStatus } from './trialFormat';

export function evaluateLipinski({ weight, logP, donors, acceptors }) {
  const checks = [
    {
      key: 'weight',
      label: 'Molecular Weight <= 500 Da',
      passed: typeof weight === 'number' && !Number.isNaN(weight) ? weight <= 500 : null,
    },
    {
      key: 'logP',
      label: 'LogP <= 5',
      passed: typeof logP === 'number' && !Number.isNaN(logP) ? logP <= 5 : null,
    },
    {
      key: 'donors',
      label: 'H-Bond Donors <= 5',
      passed: typeof donors === 'number' && !Number.isNaN(donors) ? donors <= 5 : null,
    },
    {
      key: 'acceptors',
      label: 'H-Bond Acceptors <= 10',
      passed: typeof acceptors === 'number' && !Number.isNaN(acceptors) ? acceptors <= 10 : null,
    },
  ];
  const evaluated = checks.filter((c) => c.passed !== null);
  const passedCount = evaluated.filter((c) => c.passed).length;
  return {
    checks,
    passedCount,
    evaluatedCount: evaluated.length,
    allPassed: evaluated.length === 4 && passedCount === 4,
  };
}

/**
 * Build a strictly factual summary digest derived only from real queried database data.
 * Never fabricates scores, risk labels, bioactivity metrics, or drug claims on proteins.
 */
export function buildEntityDigest({
  item,
  metrics = null,
  entityMeta = null,
  fdaData = null,
  clinicalData = null,
  pubChemData = null,
  reactomePathways = null,
  ensemblData = null,
  gwasData = null,
  loading = false,
}) {
  if (!item) {
    return {
      title: 'Database Summary',
      subtitle: 'No entity selected.',
      statusTag: null,
      cards: [],
    };
  }

  const displayType = normalizeEntityType(item.type, item.id);
  const isProtein = isProteinTypeOrId(displayType, item.id);
  const isTrial = isTrialTypeOrId(displayType, item.id);

  if (isProtein) {
    const description =
      entityMeta?.functionSummary ||
      entityMeta?.recommendedName ||
      (item.details && item.details.trim()) ||
      null;

    const locationText =
      entityMeta?.locations && entityMeta.locations.length > 0
        ? `Subcellular locations: ${entityMeta.locations.join(', ')}.`
        : null;

    const pdbText =
      typeof entityMeta?.pdbCount === 'number'
        ? entityMeta.pdbCount > 0
          ? `${entityMeta.pdbCount} experimental PDB structure${entityMeta.pdbCount === 1 ? '' : 's'} linked in UniProt.`
          : 'No experimental PDB structures linked in UniProt.'
        : null;

    const profileParts = [];
    if (description) {
      profileParts.push(description);
    } else if (loading) {
      profileParts.push('Loading UniProt protein summary...');
    } else {
      profileParts.push('No UniProt description is available for this protein.');
    }
    if (locationText) profileParts.push(locationText);
    if (pdbText) profileParts.push(pdbText);

    const hasRealActivity =
      metrics &&
      metrics.available !== false &&
      ((metrics.value1 && metrics.value1 !== 'N/A') ||
        (metrics.value2 && metrics.value2 !== 'N/A') ||
        (metrics.value3 && metrics.value3 !== 'N/A' && metrics.value3 !== '0 assays'));

    const activityText = loading && !metrics
      ? 'Querying ChEMBL bioactivity records...'
      : hasRealActivity
        ? `ChEMBL records report ${metrics.label1}: ${metrics.value1}, ${metrics.label2}: ${metrics.value2}, across ${metrics.value3}.`
        : 'No ChEMBL activity data is available for this protein.';

    const contextParts = [];
    if (ensemblData && ensemblData.chromosome) {
      contextParts.push(
        `Ensembl maps this gene to chromosome ${ensemblData.chromosome} (${ensemblData.start} to ${ensemblData.end}, strand ${ensemblData.strand}).`
      );
    }
    if (Array.isArray(reactomePathways) && reactomePathways.length > 0) {
      contextParts.push(
        `Reactome lists ${reactomePathways.length} linked pathway${reactomePathways.length === 1 ? '' : 's'}, including ${reactomePathways[0].name}.`
      );
    }
    if (Array.isArray(gwasData) && gwasData.length > 0) {
      contextParts.push(
        `GWAS Catalog lists ${gwasData.length} associated trait record${gwasData.length === 1 ? '' : 's'}.`
      );
    }

    const contextText =
      contextParts.length > 0
        ? contextParts.join(' ')
        : 'Additional pathway, genomic, expression, and GWAS records load when you open their tabs below.';

    return {
      title: 'Protein Database Summary',
      subtitle: 'Factual summary built from UniProt, ChEMBL, Reactome, and Ensembl records',
      statusTag:
        typeof entityMeta?.pdbCount === 'number' && entityMeta.pdbCount > 0
          ? `${entityMeta.pdbCount} PDB structures`
          : 'UniProt Protein',
      cards: [
        {
          id: 'profile',
          label: 'UniProt Profile',
          accent: 'primary',
          text: profileParts.join(' '),
        },
        {
          id: 'activity',
          label: 'ChEMBL Activity',
          accent: 'secondary',
          text: activityText,
        },
        {
          id: 'context',
          label: 'Pathways & Genomics',
          accent: 'emerald',
          text: contextText,
        },
      ],
    };
  }

  if (isTrial) {
    const titleText = entityMeta?.briefTitle || item.name || item.id;
    const sponsorText = entityMeta?.sponsor ? `Lead sponsor: ${entityMeta.sponsor}.` : null;
    const readableStatus = entityMeta?.overallStatus ? formatTrialStatus(entityMeta.overallStatus) : '';
    const statusText = readableStatus
      ? `Overall status: ${readableStatus}.`
      : item.details && item.details.trim()
        ? item.details
        : null;

    const overviewParts = [titleText];
    if (sponsorText) overviewParts.push(sponsorText);
    if (statusText) overviewParts.push(statusText);

    const formattedPhase =
      metrics?.value2 && metrics.value2 !== 'N/A'
        ? formatTrialPhase(metrics.value2)
        : entityMeta?.phaseLabel || 'N/A';

    const hasDesign =
      metrics &&
      ((metrics.value1 && metrics.value1 !== 'N/A') ||
        (metrics.value2 && metrics.value2 !== 'N/A') ||
        (metrics.value3 && metrics.value3 !== 'N/A'));

    const designText = loading && !metrics
      ? 'Loading ClinicalTrials.gov study design...'
      : hasDesign
        ? `Enrollment: ${metrics.value1}. Phase: ${formattedPhase}. Completion: ${metrics.value3}.`
        : 'No ClinicalTrials.gov enrollment or phase data is available for this study.';

    const conditions =
      entityMeta?.conditions && entityMeta.conditions.length > 0
        ? `Conditions: ${entityMeta.conditions.slice(0, 3).join(', ')}.`
        : null;
    const locations =
      entityMeta?.countries && entityMeta.countries.length > 0
        ? `Locations: ${entityMeta.countries.slice(0, 3).join(', ')}.`
        : null;
    const scopeText =
      conditions || locations
        ? [conditions, locations].filter(Boolean).join(' ')
        : 'No condition or site location details are available for this study.';

    return {
      title: 'Clinical Study Summary',
      subtitle: 'Factual summary built from ClinicalTrials.gov study records',
      statusTag: readableStatus || (formattedPhase !== 'N/A' ? formattedPhase : 'Clinical Trial'),
      cards: [
        {
          id: 'overview',
          label: 'Study Overview',
          accent: 'primary',
          text: overviewParts.join(' '),
        },
        {
          id: 'design',
          label: 'Enrollment & Phase',
          accent: 'secondary',
          text: designText,
        },
        {
          id: 'scope',
          label: 'Conditions & Sites',
          accent: 'emerald',
          text: scopeText,
        },
      ],
    };
  }

  // Drug / Small molecule
  const molParts = [];
  if (entityMeta?.descriptionSummary) {
    molParts.push(entityMeta.descriptionSummary);
  } else {
    if (entityMeta?.moleculeType) {
      molParts.push(`Molecule type: ${entityMeta.moleculeType}.`);
    } else if (item.details && item.details.trim()) {
      const normalizedDetails = item.details
        .replace(/Max Phase 4\.0\b/gi, 'Approved (Phase IV)')
        .replace(/\s*\|\s*/g, ', ');
      molParts.push(`${normalizedDetails}.`);
    }
    if (entityMeta?.clinicalPhase) {
      molParts.push(`ChEMBL max clinical phase: ${entityMeta.clinicalPhase}.`);
    }
    if (entityMeta?.mechanismOfAction && entityMeta.mechanismOfAction !== 'N/A') {
      molParts.push(`Mechanism: ${entityMeta.mechanismOfAction}.`);
    }
    if (entityMeta?.pubchemDescription) {
      molParts.push(entityMeta.pubchemDescription);
    }
  }
  const molText =
    molParts.length > 0
      ? molParts.join(' ')
      : loading
        ? 'Loading ChEMBL and PubChem compound profile...'
        : 'No ChEMBL mechanism or clinical phase data is available for this compound.';

  const hasDrugActivity =
    metrics &&
    metrics.available !== false &&
    ((metrics.value1 && metrics.value1 !== 'N/A') ||
      (metrics.value2 && metrics.value2 !== 'N/A') ||
      (metrics.value3 && metrics.value3 !== 'N/A'));

  const activityParts = [];
  if (hasDrugActivity) {
    activityParts.push(
      `ChEMBL reports ${metrics.label1}: ${metrics.value1}, ${metrics.label2}: ${metrics.value2}, ${metrics.label3}: ${metrics.value3}.`
    );
  } else if (loading && !metrics) {
    activityParts.push('Querying ChEMBL bioactivity records...');
  } else {
    activityParts.push('No ChEMBL bioactivity data is available for this compound.');
  }
  if (clinicalData && clinicalData.total > 0) {
    activityParts.push(
      `ClinicalTrials.gov lists ${clinicalData.total} registered studies (${clinicalData.completed} completed, ${clinicalData.terminated} terminated).`
    );
  }

  const chemSafetyParts = [];
  if (pubChemData && typeof pubChemData.weight === 'number') {
    const lip = evaluateLipinski(pubChemData);
    chemSafetyParts.push(
      `PubChem reports MW ${pubChemData.weight.toFixed(1)} Da and ${lip.passedCount}/${lip.evaluatedCount} Lipinski Rule of Five criteria met.`
    );
  }
  if (fdaData && fdaData.available !== false && typeof fdaData.total === 'number' && fdaData.total > 0) {
    chemSafetyParts.push(
      `openFDA lists ${fdaData.total.toLocaleString()} adverse event reports (${fdaData.hospitalization.toLocaleString()} hospitalizations).`
    );
  }
  const chemSafetyText =
    chemSafetyParts.length > 0
      ? chemSafetyParts.join(' ')
      : 'Open the Cheminformatics or FDA Safety tabs to load PubChem descriptors and openFDA adverse event reports.';

  return {
    title: 'Compound Database Summary',
    subtitle: 'Factual summary built from ChEMBL, PubChem, openFDA, and ClinicalTrials.gov records',
    statusTag: entityMeta?.clinicalPhase || displayType,
    cards: [
      {
        id: 'mechanism',
        label: 'ChEMBL Profile',
        accent: 'primary',
        text: molText,
      },
      {
        id: 'activity',
        label: 'Bioactivity & Trials',
        accent: 'secondary',
        text: activityParts.join(' '),
      },
      {
        id: 'safety',
        label: 'Descriptors & Safety',
        accent: 'emerald',
        text: chemSafetyText,
      },
    ],
  };
}
