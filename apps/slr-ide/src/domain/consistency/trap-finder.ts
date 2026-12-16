import type { GroundTruthBinaryLabel } from '@/domain/prompt-lab/ground-truth-types';
import { round4 } from '@/domain/validation/agreement-intervals';

export type TrapKind = 'NEAR_MISS_FN' | 'NEAR_MISS_FP' | 'AMBIGUOUS_BOUNDARY';
export type TrapScoringMode = 'TF_IDF' | 'HYBRID_EMBEDDING';

export interface TrapDocumentInput {
  readonly id: string;
  readonly recordId?: string | null;
  readonly title: string;
  readonly abstract: string;
  readonly currentLabel?: GroundTruthBinaryLabel | null;
}

export interface TrapCandidate {
  readonly id: string;
  readonly recordId?: string | null;
  readonly title: string;
  readonly abstract: string;
  readonly currentLabel?: GroundTruthBinaryLabel | null;
  readonly trapKind: TrapKind;
  readonly trapScore: number;
  readonly simToPositive: number;
  readonly simToNegative: number;
  readonly matchedKeywords: readonly string[];
  readonly scoringMode: TrapScoringMode;
  readonly explanation: string;
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'been', 'being', 'have', 'has', 'had', 'not', 'but', 'into', 'than', 'then',
  'their', 'there', 'these', 'those', 'using', 'used', 'based', 'study', 'studies',
  'review', 'paper', 'results', 'method', 'methods', 'approach', 'analysis', 'can',
]);

export function formatTrapKindLabel(kind: TrapKind): string {
  switch (kind) {
    case 'NEAR_MISS_FN': return 'Near-miss false negative';
    case 'NEAR_MISS_FP': return 'Near-miss false positive';
    case 'AMBIGUOUS_BOUNDARY': return 'Ambiguous boundary';
  }
}

export function tokenizeForTfIdf(text: string): string[] {
  const matches = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  return matches.filter((tok) => tok.length >= 3 && !STOPWORDS.has(tok));
}

export function buildTfIdfVectors(
  docs: ReadonlyArray<{ readonly id: string; readonly text: string }>
): Map<string, Map<string, number>> {
  const df = new Map<string, number>();
  const tokenized = new Map<string, string[]>();
  for (const doc of docs) {
    const toks = tokenizeForTfIdf(doc.text);
    tokenized.set(doc.id, toks);
    for (const uniq of new Set(toks)) {
      const prev = df.get(uniq);
      df.set(uniq, (prev !== undefined ? prev : 0) + 1);
    }
  }
  const nDocs = docs.length;
  const vectors = new Map<string, Map<string, number>>();
  for (const doc of docs) {
    const toks = tokenized.get(doc.id)!;
    const tf = new Map<string, number>();
    for (const t of toks) {
      const prev = tf.get(t);
      tf.set(t, (prev !== undefined ? prev : 0) + 1);
    }
    const vec = new Map<string, number>();
    let normSq = 0;
    for (const [term, count] of tf.entries()) {
      const docFreq = df.get(term)!;
      const idf = Math.log((nDocs + 1) / (docFreq + 1)) + 1;
      const weight = (1 + Math.log(count)) * idf;
      vec.set(term, weight);
      normSq += weight * weight;
    }
    const norm = Math.sqrt(normSq);
    if (norm > 0) {
      for (const [term, weight] of vec.entries()) vec.set(term, weight / norm);
    }
    vectors.set(doc.id, vec);
  }
  return vectors;
}

export function cosineSimilaritySparse(
  a: ReadonlyMap<string, number>,
  b: ReadonlyMap<string, number>
): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const [k, v] of a.entries()) {
    normA += v * v;
    const bVal = b.get(k);
    if (bVal !== undefined) dot += v * bVal;
  }
  for (const v of b.values()) normB += v * v;
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-12 ? dot / denom : 0;
}

export function cosineSimilarityDense(
  a: readonly number[],
  b: readonly number[]
): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const av = a[i]!;
    const bv = b[i]!;
    dot += av * bv;
    normA += av * av;
    normB += bv * bv;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 1e-12 ? Math.max(0, dot / denom) : 0;
}

function buildSparseCentroid(vectors: ReadonlyArray<ReadonlyMap<string, number>>): Map<string, number> {
  const centroid = new Map<string, number>();
  if (vectors.length === 0) return centroid;
  for (const vec of vectors) {
    for (const [k, v] of vec.entries()) {
      const prev = centroid.get(k);
      centroid.set(k, (prev !== undefined ? prev : 0) + v / vectors.length);
    }
  }
  return centroid;
}

function buildDenseCentroid(vectors: ReadonlyArray<readonly number[]>): number[] | null {
  if (vectors.length === 0) return null;
  const dim = vectors[0]!.length;
  if (dim === 0) return null;
  const out = new Array<number>(dim).fill(0);
  for (const v of vectors) {
    if (v.length !== dim) return null;
    for (let i = 0; i < dim; i++) out[i] = out[i]! + v[i]! / vectors.length;
  }
  return out;
}

export function findBoundaryTraps(params: {
  readonly positives: readonly TrapDocumentInput[];
  readonly negatives: readonly TrapDocumentInput[];
  readonly candidates: readonly TrapDocumentInput[];
  readonly denseVectorsById?: ReadonlyMap<string, readonly number[]>;
  readonly limit?: number;
}): readonly TrapCandidate[] {
  const { positives, negatives, candidates, denseVectorsById } = params;
  if ((positives.length === 0 && negatives.length === 0) || candidates.length === 0) {
    return [];
  }
  const allDocs = [...positives, ...negatives, ...candidates].map((d) => ({
    id: d.id,
    text: `${d.title} ${d.abstract}`,
  }));
  const tfidfMap = buildTfIdfVectors(allDocs);
  const posCentroid = buildSparseCentroid(positives.map((p) => tfidfMap.get(p.id)!));
  const negCentroid = buildSparseCentroid(negatives.map((n) => tfidfMap.get(n.id)!));

  const posDense = denseVectorsById
    ? buildDenseCentroid(positives.map((p) => denseVectorsById.get(p.id)).filter((v): v is readonly number[] => Boolean(v)))
    : null;
  const negDense = denseVectorsById
    ? buildDenseCentroid(negatives.map((n) => denseVectorsById.get(n.id)).filter((v): v is readonly number[] => Boolean(v)))
    : null;

  const out: TrapCandidate[] = [];
  for (const cand of candidates) {
    const vec = tfidfMap.get(cand.id)!;
    const tfidfPos = positives.length > 0 ? cosineSimilaritySparse(vec, posCentroid) : 0;
    const tfidfNeg = negatives.length > 0 ? cosineSimilaritySparse(vec, negCentroid) : 0;
    const candDense = denseVectorsById?.get(cand.id);
    const useHybrid = Boolean(candDense && (posDense || negDense));
    const simPos = useHybrid && posDense
      ? 0.5 * tfidfPos + 0.5 * cosineSimilarityDense(candDense!, posDense)
      : tfidfPos;
    const simNeg = useHybrid && negDense
      ? 0.5 * tfidfNeg + 0.5 * cosineSimilarityDense(candDense!, negDense)
      : tfidfNeg;

    let trapKind: TrapKind = 'AMBIGUOUS_BOUNDARY';
    let rawScore = 0;
    if (cand.currentLabel === 'EXCLUDE') {
      trapKind = 'NEAR_MISS_FN';
      rawScore = simPos * (1 - 0.3 * simNeg);
    } else if (cand.currentLabel === 'INCLUDE') {
      trapKind = 'NEAR_MISS_FP';
      rawScore = simNeg * (1 - 0.3 * simPos);
    } else if (positives.length > 0 && negatives.length > 0) {
      const balance = (2 * Math.min(simPos, simNeg)) / Math.max(simPos + simNeg, 1e-6);
      rawScore = balance * Math.max(simPos, simNeg);
    } else {
      rawScore = Math.max(simPos, simNeg);
    }
    const trapScore = round4(rawScore);
    if (trapScore <= 0) continue;

    const sharedTerms = Array.from(vec.entries())
      .map(([term, w]) => {
        const refPos = posCentroid.get(term);
        const refNeg = negCentroid.get(term);
        const ref = Math.max(refPos !== undefined ? refPos : 0, refNeg !== undefined ? refNeg : 0);
        return { term, score: w * ref };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((x) => x.term);

    const scoringMode: TrapScoringMode = useHybrid ? 'HYBRID_EMBEDDING' : 'TF_IDF';
    out.push({
      id: cand.id,
      recordId: cand.recordId ?? null,
      title: cand.title,
      abstract: cand.abstract,
      currentLabel: cand.currentLabel ?? null,
      trapKind,
      trapScore,
      simToPositive: round4(simPos),
      simToNegative: round4(simNeg),
      matchedKeywords: sharedTerms,
      scoringMode,
      explanation: `${formatTrapKindLabel(trapKind)} (Include sim ${round4(simPos)}, Exclude sim ${round4(simNeg)})`,
    });
  }

  return out
    .sort((a, b) => b.trapScore - a.trapScore)
    .slice(0, params.limit !== undefined && params.limit > 0 ? params.limit : 20);
}
