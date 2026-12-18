export interface JourneySnowballDescendant {
  readonly id: string;
  readonly direction: string;
  readonly foundRecordId: string;
  readonly foundShortId: string;
  readonly foundTitle: string;
  readonly iterationId: string;
  readonly createdAt: string;
}

export interface JourneyStage4ExtractedField {
  readonly key: string;
  readonly label: string;
  readonly value: string;
  readonly quotes: ReadonlyArray<{
    readonly id: string;
    readonly text: string;
    readonly page: number | null;
    readonly matchStatus: string;
  }>;
}

export interface JourneyHitlProvenanceEntry {
  readonly id: string;
  readonly stage: number;
  readonly track: string;
  readonly reviewerId: string;
  readonly decision: string;
  readonly provenanceBadge: string;
  readonly rationale: string;
  readonly signedAt: string;
}
