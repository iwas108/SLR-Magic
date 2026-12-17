export function createSampleClinicalBundle() {
  const samplePapers = [
    {
      Paper_ID: 'Martens2021_CGM_RCT',
      Title: 'Effect of Continuous Glucose Monitoring on Glycemic Control in Patients With Type 2 Diabetes Treated With Basal Insulin: A Randomized Clinical Trial',
      Authors: 'Martens T, Beck RW, Bailey R, Ruedy KJ, Calhoun P, et al.',
      Year: 2021,
      Venue: 'JAMA',
      DOI: '10.1001/jama.2021.7444',
      Abstract: 'In this multicenter randomized clinical trial of 175 adults with poorly controlled type 2 diabetes receiving basal insulin, continuous glucose monitoring (CGM) compared with blood glucose meter monitoring resulted in significantly lower HbA1c levels at 8 months (adjusted difference, -0.4%; 95% CI, -0.8% to -0.1%; P = .02) and greater time in target glucose range (70-180 mg/dL).',
    },
    {
      Paper_ID: 'Beck2017_DIAMOND_T2D',
      Title: 'Continuous Glucose Monitoring Versus Usual Care in Patients With Type 2 Diabetes Receiving Multiple Daily Insulin Injections: A Randomized Trial',
      Authors: 'Beck RW, Riddlesworth TD, Ruedy K, Ahmann A, Haller S, et al.',
      Year: 2017,
      Venue: 'Annals of Internal Medicine',
      DOI: '10.7326/M16-2855',
      Abstract: 'Among 158 adults with type 2 diabetes receiving multiple daily insulin injections, CGM use over 24 weeks reduced mean HbA1c from 8.5% to 7.7% versus 8.5% to 8.0% with usual care (adjusted difference, -0.3%; P = .022), with high treatment satisfaction and low hypoglycemia incidence.',
    },
    {
      Paper_ID: 'Vigotsky2023_Editorial',
      Title: 'Commentary on Digital Health Adoption in Primary Care Settings',
      Authors: 'Vigotsky A, Patel R',
      Year: 2023,
      Venue: 'Primary Care Perspectives',
      DOI: '10.1000/pcp.2023.104',
      Abstract: 'An opinion commentary discussing workflow integration barriers for mobile health tools in outpatient primary care clinics without primary clinical trial data or glycemic outcomes.',
    },
    {
      Paper_ID: 'Yaron2019_FlashCGM_T2D',
      Title: 'Effect of Flash Glucose Monitoring Technology on Glycemic Control and Treatment Satisfaction in Patients With Type 2 Diabetes',
      Authors: 'Yaron M, Roitman E, Aharon-Hananel G, Landau Z, Ganz T, et al.',
      Year: 2019,
      Venue: 'Diabetes Care',
      DOI: '10.2337/dc18-0166',
      Abstract: 'In a 10-week randomized controlled trial of 101 patients with type 2 diabetes on multiple daily insulin injections, flash glucose monitoring reduced HbA1c by 0.82% compared with 0.33% in the control group (P = .005) and improved Diabetes Treatment Satisfaction Questionnaire scores.',
    },
  ];
  const protocol = {
    id: 'proto-sample-cgm-t2d-v1',
    projectId: 'sample-cgm-t2d',
    version: '1.0.0',
    status: 'FROZEN',
    domainContext: 'Clinical Endocrinology (CGM in Type 2 Diabetes)',
    researchQuestions: [
      { id: 'RQ1', question: 'Does continuous glucose monitoring reduce HbA1c and increase time-in-range in adults with Type 2 diabetes?' },
    ],
    inclusionCriteria: [
      { id: 'IC-1', text: 'Primary empirical clinical trial or cohort study in adults with Type 2 diabetes.' },
      { id: 'IC-2', text: 'Evaluates real-time CGM or flash glucose monitoring with reported glycemic outcomes.' },
    ],
    exclusionCriteria: [
      { id: 'EC-1', text: 'Editorial, commentary, protocol-only, or secondary review.' },
      { id: 'EC-2', text: 'Evaluates only Type 1 diabetes or lacks CGM intervention.' },
    ],
    codebook: {
      version: '1.0.0',
      fields: [
        { key: 'study_design', label: 'Primary Study Design', description: 'Empirical study design category', type: 'enum', enumValues: ['RCT', 'Cohort', 'Cross-sectional'], required: true },
        { key: 'outcome_domains', label: 'Glycemic Outcomes', description: 'Reported glycemic outcome domains', type: 'multi_enum', enumValues: ['HbA1c', 'Time in Range', 'Hypoglycemia'], required: true },
        { key: 'sample_size', label: 'Enrolled Participants (N)', description: 'Total enrolled sample size', type: 'number_with_unit', unit: 'participants', required: true },
      ],
    },
    frozenAt: '2026-01-01T00:00:00.000Z',
    frozenHash: 'sample_cgm_t2d_frozen_hash_v1',
  };
  const metadata = {
    format: 'slr-review',
    version: '2.0',
    stage: 1,
    reviewerSlotId: 'Rater_A',
    sha256Verified: true,
    protocol,
    codebook_fields: ['study_design', 'outcome_domains', 'sample_size'],
    originalBundle: {
      schemaVersion: '2.0.0',
      format: 'slr-review',
      projectId: 'sample-cgm-t2d',
      protocol,
      stage: 1,
      reviewerSlotId: 'Rater_A',
      blindedRecords: samplePapers.map((p) => ({
        paperId: p.Paper_ID,
        title: p.Title,
        abstract: p.Abstract,
        year: p.Year,
        doi: p.DOI,
      })),
      decisions: [],
      exportedAt: '2026-01-01T00:00:00.000Z',
    },
  };
  return { papers: samplePapers, metadata };
}
