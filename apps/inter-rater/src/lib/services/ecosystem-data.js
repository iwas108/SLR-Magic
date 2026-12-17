export const ECOSYSTEM_MODULES = [
  {
    id: 'slr-workbench',
    name: 'SLR Workbench',
    shortName: 'SLR Workbench',
    role: 'Central Local-First Control Hub & AI Proposal Workbench',
    tagline: 'Coordinates SQLite storage, dynamic protocols, local-first LLMs, and HITL Track A/B workflows.',
    description:
      'Hosts project-isolated SQLite databases (slr.db + slr_texts.db), RFC 4180/RIS/BibTeX ingestion, snowballing, legal-safe PDF acquisition, local-first & cloud LLM adapters, Prompt Lab & Consistency Workbench, and Track A/B governance.',
    techStack: ['Next.js 16', 'React 19', 'Drizzle + SQLite', 'Tailwind CSS v4', 'Ollama / LocalOpenAI / Cloud'],
    defaultPort: 3000,
    badgeText: 'Central Hub',
    badgeVariant: 'primary',
    gradient: 'from-blue-600/20 via-indigo-600/10 to-transparent',
    iconName: 'Laptop',
    capabilities: [
      {
        title: 'Multi-Context Dynamic Protocols & Codebooks',
        desc: 'Configure domain-neutral research protocols, stage toggles, eligibility criteria, QA rubrics, and typed 6-kind codebooks.',
      },
      {
        title: 'Local-First Multi-Vendor Model Hub',
        desc: 'Runs pure-fetch local adapters (Ollama, llama-server, LM Studio, vLLM) and cloud adapters emitting non-authoritative PROPOSALs.',
      },
      {
        title: 'Track A & Track B HITL Governance',
        desc: 'Exports strictly blinded .slr-review v2.0 bundles for multi-human review and ingests signed .slr-review-consensus packages.',
      },
    ],
    inputs: ['BibTeX (.bib)', 'RIS (.ris)', 'CSV (.csv)', 'Signed Consensus (.slr-review-consensus)'],
    outputs: ['Blinded Review Bundles (.slr-review)', 'Snapshot Bundles (.slr-viewer)', 'Project Archives (.slr-archive)'],
    isLocalOnly: true,
    isBlindedSafe: false,
    documentationAnchor: 'architecture.md',
  },
  {
    id: 'inter-rater',
    name: 'Inter-Rater Blinded Client',
    shortName: 'Inter-Rater',
    role: 'Blinded Track A Human Review & Consensus Client',
    tagline: 'Offline-first SPA for independent 4-stage human review, IRR metrics, and consensus signing.',
    description:
      'Facilitates blinded multi-human review across Stages 1–4 without revealing AI proposals or co-reviewer choices. Computes Cohen kappa, Fleiss kappa, and Krippendorff alpha, and signs .slr-review-consensus v2.0 bundles with SHA-256.',
    techStack: ['React 19', 'Vite', 'Dexie.js (IndexedDB)', 'Tailwind CSS v4', '@slr-magic/contracts'],
    defaultPort: 3001,
    badgeText: 'Track A Client',
    badgeVariant: 'emerald',
    gradient: 'from-emerald-600/20 via-teal-600/10 to-transparent',
    iconName: 'ShieldCheck',
    capabilities: [
      {
        title: 'Dynamic 4-Stage Blinded Review',
        desc: 'Adapts automatically to Stage 1 (T&A), Stage 2 (Full-Text), Stage 3 (QA Rubric), and Stage 4 (Dynamic Codebook).',
      },
      {
        title: 'Local PDF Attachment & [Page N] Quotes',
        desc: 'Reviewers attach local PDFs inside the browser and record verified page-anchored verbatim quote spans.',
      },
      {
        title: 'IRR & SHA-256 Consensus Merge',
        desc: 'Compares 2+ reviewer .slr-review bundles, resolves disagreements, and exports a signed .slr-review-consensus file.',
      },
    ],
    inputs: ['Blinded Review Bundle (.slr-review v2.0)'],
    outputs: ['Completed Review Bundle (.slr-review v2.0)', 'Signed Consensus Bundle (.slr-review-consensus v2.0)'],
    isLocalOnly: true,
    isBlindedSafe: true,
    documentationAnchor: 'architecture.md',
  },
  {
    id: 'slr-viewer',
    name: 'SLR-Viewer Snapshot Visualizer',
    shortName: 'SLR-Viewer',
    role: 'Read-Only Publication Presentation & Evaluation Client',
    tagline: 'Offline visualizer rendering 13-invariant PRISMA 2020 diagrams, 19 ECharts panels, and 3D scenes.',
    description:
      'Operates 100% offline in client browsers or via the native Go launcher to inspect .slr-viewer v2.0 snapshots with provenance badges and dynamic codebook visualizations.',
    techStack: ['React 19', 'Vite', 'Dexie.js (IndexedDB)', 'Apache ECharts', 'Three.js', 'Tailwind CSS v4'],
    defaultPort: 3002,
    badgeText: 'Presentation SPA',
    badgeVariant: 'purple',
    gradient: 'from-purple-600/20 via-pink-600/10 to-transparent',
    iconName: 'BarChart3',
    capabilities: [
      {
        title: '13-Invariant PRISMA 2020 Flowchart',
        desc: 'Renders validated PRISMA 2020 flow diagrams with vector SVG and PDF export.',
      },
      {
        title: '19-Chart Dynamic Codebook Studio',
        desc: 'Visualizes Unique Paper Prevalence vs Hare-Hamilton Tag Share Distribution directly from CodebookField definitions.',
      },
      {
        title: 'Transparent Provenance Ledger',
        desc: 'Distinguishes HUMAN_VERIFIED, HUMAN_SUPERVISED_UNANIMOUS, and PENDING records.',
      },
    ],
    inputs: ['Dataset Snapshot Bundle (.slr-viewer v2.0)'],
    outputs: ['Vector SVG Charts', 'PRISMA Diagrams', 'FAIR Cohort CSV'],
    isLocalOnly: false,
    isBlindedSafe: false,
    documentationAnchor: 'architecture.md',
  },
  {
    id: 'pdfish',
    name: 'PDFish Connector (Optional External)',
    shortName: 'PDFish',
    role: 'External Opt-In Full-Text Retrieval Connector',
    tagline: 'Disabled-by-default HTTP connector for authorized full-text PDF retrieval outside SLR-Magic.',
    description:
      'Runs completely outside the SLR-Magic repository. When explicitly enabled by the user, SLR Workbench verifies %PDF- magic headers, size limits, and SHA-256 checksums.',
    techStack: ['Opt-In HTTP DTOs', '%PDF- Header Guard', 'SHA-256 Verification'],
    defaultPort: 5000,
    badgeText: 'External Opt-In',
    badgeVariant: 'sky',
    gradient: 'from-sky-600/20 via-cyan-600/10 to-transparent',
    iconName: 'Cpu',
    capabilities: [
      {
        title: 'Disabled by Default',
        desc: 'Zero scraping dependencies inside SLR-Magic; opt-in HTTP API only.',
      },
      {
        title: 'SHA-256 & Size Cap Enforcement',
        desc: 'Enforces configurable maxPdfSizeMb (up to 250 MB) and %PDF- header validation.',
      },
    ],
    inputs: ['Retrieval Queue HTTP DTOs'],
    outputs: ['Verified PDF Files (.pdf)', 'SHA-256 Checksums'],
    isLocalOnly: true,
    isBlindedSafe: false,
  },
];

export const ECOSYSTEM_WORKFLOW_STEPS = [
  {
    step: 1,
    name: 'Protocol & Literature Ingestion',
    fromModuleId: 'external',
    toModuleId: 'slr-workbench',
    exchangeType: 'Import',
    fileFormat: 'CSV / RIS / BibTeX',
    description:
      'Configure dynamic research protocol and codebook in SLR Workbench, then ingest and deduplicate bibliographic records.',
    privacyGuarantee: 'Stored locally in project-isolated SQLite databases.',
  },
  {
    step: 2,
    name: 'Blinded Track A Bundle Export',
    fromModuleId: 'slr-workbench',
    toModuleId: 'inter-rater',
    exchangeType: 'File Handoff',
    fileFormat: '.slr-review (v2.0)',
    description:
      'SLR Workbench exports stage-specific blinded .slr-review v2.0 bundles with SHA-256 checksums and zero AI proposals.',
    privacyGuarantee: 'AI outputs and co-reviewer ratings are completely excluded.',
  },
  {
    step: 3,
    name: 'Blinded Review & Signed Consensus',
    fromModuleId: 'inter-rater',
    toModuleId: 'slr-workbench',
    exchangeType: 'Consensus Import',
    fileFormat: '.slr-review-consensus (v2.0)',
    description:
      'Reviewers score papers in Inter-Rater, merge 2+ completed bundles to compute IRR, resolve disagreements, and sign a SHA-256 consensus bundle.',
    privacyGuarantee: 'Authoritative HUMAN_VERIFIED decisions written only after signed consensus import.',
  },
  {
    step: 4,
    name: 'Offline Snapshot Visualization',
    fromModuleId: 'slr-workbench',
    toModuleId: 'slr-viewer',
    exchangeType: 'Offline Snapshot',
    fileFormat: '.slr-viewer (v2.0)',
    description:
      'SLR Workbench exports a self-contained v2.0 snapshot bundle for 19-chart ECharts Studio, PRISMA 2020, and 3D template scenes.',
    privacyGuarantee: '100% offline read-only snapshot with zero API keys or local paths.',
  },
];

export const ECOSYSTEM_FILE_SPECS = [
  {
    extension: '.slr-review',
    fullName: 'SLR-Magic v2.0 Blinded Review Bundle',
    primaryProducer: 'SLR Workbench (Track A Export) / Inter-Rater (Completed Export)',
    primaryConsumer: 'Inter-Rater (Import & Consensus Merge)',
    purpose: 'Facilitates double-blind multi-human review across Stages 1–4.',
    formatDescription: 'Zod-validated SlrReviewBundleV2 JSON with optional SHA-256 digest.',
    privacyNote: 'Excludes AI proposals and co-reviewer choices.',
  },
  {
    extension: '.slr-review-consensus',
    fullName: 'SLR-Magic v2.0 Signed Track A Consensus Bundle',
    primaryProducer: 'Inter-Rater Consensus & IRR Workbench',
    primaryConsumer: 'SLR Workbench (Track A Consensus Import)',
    purpose: 'Delivers adjudicated HUMAN_VERIFIED decisions and quotes back into SLR Workbench.',
    formatDescription: 'Zod-validated SignedConsensusBundleV2 JSON with mandatory SHA-256 verification.',
    privacyNote: 'Verified by SHA-256 before authoritative persistence.',
  },
  {
    extension: '.slr-viewer',
    fullName: 'SLR-Magic v2.0 Snapshot Bundle',
    primaryProducer: 'SLR Workbench (Export)',
    primaryConsumer: 'SLR-Viewer SPA & Go Launcher',
    purpose: 'Self-contained offline bundle for PRISMA 2020, ECharts Studio, and 3D scenes.',
    formatDescription: 'Zod-validated SlrViewerSnapshotV2 JSON (Schema v2.0.0).',
    privacyNote: 'API keys and local system paths are excluded.',
  },
  {
    extension: '.slr-archive',
    fullName: 'SLR-Magic v2.0 Portable Project Archive',
    primaryProducer: 'SLR Workbench (Export)',
    primaryConsumer: 'SLR Workbench (Import)',
    purpose: 'Full portable backup of project protocols, records, decisions, and consistency runs.',
    formatDescription: 'Zod-validated SlrArchiveV2 JSON (Schema v2.0.0).',
    privacyNote: 'Project-isolated and free of vault secrets.',
  },
];

export function resolveModuleUrl(defaultPort, moduleId, fallbackPath) {
  if (typeof window !== 'undefined') {
    const hostname = window.location.hostname || 'localhost';
    const protocol = window.location.protocol || 'http:';
    if (defaultPort) {
      return `${protocol}//${hostname}:${defaultPort}`;
    }
  }
  if (defaultPort) {
    return `http://localhost:${defaultPort}`;
  }
  return fallbackPath || '#';
}
