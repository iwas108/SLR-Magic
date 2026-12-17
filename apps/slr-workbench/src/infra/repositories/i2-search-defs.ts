export interface SearchDef {
  readonly v1BatchId: string;
  readonly db: string;
  readonly arm: string;
  readonly date: string;
  readonly hits: number;
  readonly autoRem: number;
  readonly autoReason: string;
  readonly otherRem: number;
  readonly otherReason: string;
  readonly file: string;
  readonly rows: number;
  readonly dupFile: number;
  readonly dupExist: number;
  readonly inserted: number;
}

export const I2_SEARCH_DEFS: readonly SearchDef[] = [
  {
    v1BatchId: 'batch-41c8ee09-114e-4dc5-8317-14bbe262616a',
    db: 'Scopus',
    arm: 'S1',
    date: '2026-10-13',
    hits: 5340,
    autoRem: 0,
    autoReason: 'None; field rule applied inside the Scopus query (see filters)',
    otherRem: 0,
    otherReason: '',
    file: 'scopus_search-1_13-10-2026.csv',
    rows: 5340,
    dupFile: 16,
    dupExist: 0,
    inserted: 5324,
  },
  {
    v1BatchId: 'batch-6965cf0f-cd68-46c5-85e9-4e6ce8f0ce24',
    db: 'Scopus',
    arm: 'S2',
    date: '2026-10-13',
    hits: 917,
    autoRem: 0,
    autoReason: 'None; field rule applied inside the Scopus query (see filters)',
    otherRem: 0,
    otherReason: '',
    file: 'scopus_search-2_13-10-2026.csv',
    rows: 917,
    dupFile: 9,
    dupExist: 23,
    inserted: 885,
  },
  {
    v1BatchId: 'batch-f3c30ba7-48ee-4577-83e5-934165d2c5c2',
    db: 'IEEE Xplore',
    arm: 'S1',
    date: '2026-10-13',
    hits: 6529,
    autoRem: 2623,
    autoReason:
      'Field rule (field_filter.py v2.1): hardware/edge terms absent from title, abstract and author keywords; matched only through IEEE/INSPEC index fields',
    otherRem: 0,
    otherReason: '',
    file: 'ieee_search-1_combined_13-10-2026_kept.csv',
    rows: 3906,
    dupFile: 3,
    dupExist: 2572,
    inserted: 1331,
  },
  {
    v1BatchId: 'batch-61002985-60cc-4ff6-a377-0d715cd221b7',
    db: 'CAB Abstracts',
    arm: 'S1',
    date: '2026-10-14',
    hits: 68,
    autoRem: 2,
    autoReason:
      'Field rule (field_filter.py v2.1, title + abstract only because CAB keywords are CABI controlled descriptors): required terms matched only through CABI classification/descriptor fields',
    otherRem: 2,
    otherReason: 'Ineligible document type: 2 book chapters',
    file: 'cab_search-1_13-10-2026_import.csv',
    rows: 64,
    dupFile: 0,
    dupExist: 30,
    inserted: 34,
  },
  {
    v1BatchId: 'batch-2b07d85c-d591-4175-8075-5efd57d427c2',
    db: 'CAB Abstracts',
    arm: 'S2',
    date: '2026-10-14',
    hits: 599,
    autoRem: 467,
    autoReason:
      'Field rule (field_filter.py v2.1, title + abstract only because CAB keywords are CABI controlled descriptors): required terms matched only through CABI classification/descriptor fields',
    otherRem: 3,
    otherReason: 'Ineligible document type: 1 preprint, 1 book chapter, 1 thesis',
    file: 'cab_search-2_13-10-2026_import.csv',
    rows: 129,
    dupFile: 0,
    dupExist: 105,
    inserted: 24,
  },
];
