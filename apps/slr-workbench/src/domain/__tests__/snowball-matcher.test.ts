import { describe, expect, it } from 'vitest';
import {
  extractFirstAuthorSurname,
  isSurnameMatch,
  resolveRootId,
  buildCandidateIndex,
  matchCitationToCandidate,
  type ProjectRecordMatchCandidate,
} from '../snowballing/snowball-matcher';
import {
  MISSING_BENCHMARK_STUDIES,
  findMissingBenchmarkMatch,
} from '../snowballing/missing-benchmarks';

describe('domain/snowballing/snowball-matcher author surname extraction', () => {
  it('extracts first author surname from various formats', () => {
    expect(extractFirstAuthorSurname('Smith, J.')).toBe('smith');
    expect(extractFirstAuthorSurname('John Smith')).toBe('smith');
    expect(extractFirstAuthorSurname('John Smith, Jane Doe')).toBe('smith');
    expect(extractFirstAuthorSurname('Smith, J., Doe, A.')).toBe('smith');
    expect(extractFirstAuthorSurname('Bin Chen')).toBe('chen');
    expect(extractFirstAuthorSurname('C. Puerto-Santana')).toBe('puerto-santana');
    expect(extractFirstAuthorSurname('Sharida, M. and Al-Nuaimi, A.')).toBe('sharida');
    expect(extractFirstAuthorSurname('Zhou, X.; Wang, Y.')).toBe('zhou');
    expect(extractFirstAuthorSurname('van der Waals, J.')).toBe('van der waals');
    expect(extractFirstAuthorSurname('Sharida')).toBe('sharida');
    expect(extractFirstAuthorSurname('John Smith, J.')).toBe('john smith');
    expect(extractFirstAuthorSurname('Smith,')).toBe('smith');
    expect(extractFirstAuthorSurname(',')).toBeNull();
    expect(extractFirstAuthorSurname('; John')).toBeNull();
    expect(extractFirstAuthorSurname('***')).toBeNull();
    expect(extractFirstAuthorSurname(null)).toBeNull();
    expect(extractFirstAuthorSurname('')).toBeNull();
    expect(extractFirstAuthorSurname('   ')).toBeNull();
  });

  it('checks surname matching with hyphen/accent normalization and compound surnames', () => {
    expect(isSurnameMatch('Puerto-Santana', 'puerto-santana')).toBe(true);
    expect(isSurnameMatch('Puerto-Santana', 'santana')).toBe(true);
    expect(isSurnameMatch('santana', 'Puerto-Santana')).toBe(true);
    expect(isSurnameMatch('garcia-lopez', 'lopez-martinez')).toBe(true);
    expect(isSurnameMatch('garcia-lopez', 'smith-jones')).toBe(false);
    expect(isSurnameMatch('Puerto-Santana', 'puerto')).toBe(true);
    expect(isSurnameMatch('van der Waals', 'Waals')).toBe(true);
    expect(isSurnameMatch('Chen', 'chen')).toBe(true);
    expect(isSurnameMatch('Krayem', 'krayem')).toBe(true);
    expect(isSurnameMatch('Smith', 'Jones')).toBe(false);
    expect(isSurnameMatch('Li', 'Williams')).toBe(false);
    expect(isSurnameMatch('Wu', 'Wunderlich')).toBe(false);
    expect(isSurnameMatch('Thomas', 'Ho')).toBe(false);
    expect(isSurnameMatch(null, 'smith')).toBe(false);
    expect(isSurnameMatch('smith', null)).toBe(false);
  });
});

describe('domain/snowballing/snowball-matcher canonical resolution', () => {
  it('resolves root canonical ID traversing canonicalIntoId chains', () => {
    const canonicalMap = new Map<string, string>([
      ['rec-dup-1', 'rec-dup-2'],
      ['rec-dup-2', 'rec-root'],
    ]);

    expect(resolveRootId('rec-root', canonicalMap)).toBe('rec-root');
    expect(resolveRootId('rec-dup-1', canonicalMap)).toBe('rec-root');
    expect(resolveRootId('rec-dup-2', canonicalMap)).toBe('rec-root');
    expect(resolveRootId('rec-unknown', canonicalMap)).toBe('rec-unknown');
  });

  it('guards against cycles in canonical chains', () => {
    const cycleMap = new Map<string, string>([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(['a', 'b']).toContain(resolveRootId('a', cycleMap));
  });
});

describe('domain/snowballing/snowball-matcher matchCitationToCandidate', () => {
  const candidates: ProjectRecordMatchCandidate[] = [
    {
      id: 'rec-1',
      doi: '10.1016/j.agwat.2022.01',
      title: 'Precision Irrigation in Olive Orchards Using LoRaWAN Sensors',
      year: 2022,
      authors: 'Puerto-Santana, C.; Smith, J.',
    },
    {
      id: 'rec-dup-of-1',
      doi: '10.1016/j.agwat.2022.99',
      title: 'Precision Irrigation in Olive Orchards Using LoRaWAN Sensors (Dup)',
      year: 2022,
      canonicalIntoId: 'rec-1',
    },
    {
      id: 'rec-2',
      doi: '10.1109/access.2025.101',
      title: 'Deep Transfer Learning for Crop Disease Classification on Edge Devices',
      year: 2025,
      authors: 'Chen, B.; Zhang, L.',
    },
  ];

  const index = buildCandidateIndex(candidates);

  it('matches by normalized DOI and resolves canonical root', () => {
    const matchDoi = matchCitationToCandidate(
      { doi: 'https://doi.org/10.1016/J.AGWAT.2022.01', title: 'Ignored Title' },
      index
    );
    expect(matchDoi).toEqual({ matchedRecordId: 'rec-1', matchedBy: 'DOI' });

    // Canonical link resolution
    const matchCanonical = matchCitationToCandidate(
      { doi: '10.1016/j.agwat.2022.99', title: 'Any Title' },
      index
    );
    expect(matchCanonical).toEqual({ matchedRecordId: 'rec-1', matchedBy: 'DOI' });
  });

  it('matches by exact normalized title + year', () => {
    const matchExact = matchCitationToCandidate(
      {
        title: 'Precision irrigation in olive orchards using LoRaWAN sensors!',
        year: 2022,
      },
      index
    );
    expect(matchExact).toEqual({ matchedRecordId: 'rec-1', matchedBy: 'TITLE_YEAR' });
  });

  it('matches by fuzzy title >= 0.90 + year + first author surname', () => {
    const matchFuzzy = matchCitationToCandidate(
      {
        title: 'Precision Irrigation in Olive Orchards Using LoRaWAN Sensor', // singular sensor (similarity > 0.95)
        year: 2022,
        authors: 'C. Puerto-Santana and Others',
      },
      index
    );
    expect(matchFuzzy).toEqual({ matchedRecordId: 'rec-1', matchedBy: 'FUZZY_TITLE_AUTHOR' });
  });

  it('rejects matches when year or author surname does not match', () => {
    // Year mismatch
    const badYear = matchCitationToCandidate(
      {
        title: 'Precision Irrigation in Olive Orchards Using LoRaWAN Sensor',
        year: 2023,
        authors: 'Puerto-Santana, C.',
      },
      index
    );
    expect(badYear).toBeNull();

    // Author surname mismatch
    const badAuthor = matchCitationToCandidate(
      {
        title: 'Precision Irrigation in Olive Orchards Using LoRaWAN Sensor',
        year: 2022,
        authors: 'Williams, D.',
      },
      index
    );
    expect(badAuthor).toBeNull();

    // Title similarity below 0.90
    const lowSimilarity = matchCitationToCandidate(
      {
        title: 'Precision Irrigation with Satellite Imagery in Orchards',
        year: 2022,
        authors: 'Puerto-Santana, C.',
      },
      index
    );
    expect(lowSimilarity).toBeNull();

    // Ratio passed (same length) but similarity < 0.90
    expect(
      matchCitationToCandidate(
        {
          title: 'Precision Irrigation in Olive Orchards Using Extra Cables!',
          year: 2022,
          authors: 'Puerto-Santana, C.',
        },
        index
      )
    ).toBeNull();

    // Empty title or missing year/author
    expect(matchCitationToCandidate({ title: '' }, index)).toBeNull();
    expect(matchCitationToCandidate({ title: '   ' }, index)).toBeNull();
    expect(matchCitationToCandidate({ title: 'Precision Irrigation in Olive Orchards Using LoRaWAN Sensor', year: null, authors: 'Puerto-Santana, C.' }, index)).toBeNull();
    expect(matchCitationToCandidate({ title: 'Precision Irrigation in Olive Orchards Using LoRaWAN Sensor', year: 2022, authors: null }, index)).toBeNull();
    // Length ratio failure (< 0.9 * 0.85) continues loop
    expect(matchCitationToCandidate({ title: 'Short', year: 2022, authors: 'Puerto-Santana, C.' }, index)).toBeNull();
  });
});

describe('domain/snowballing/missing-benchmarks', () => {
  it('defines exactly the 6 missing benchmark studies', () => {
    expect(MISSING_BENCHMARK_STUDIES.length).toBe(6);
    const keys = MISSING_BENCHMARK_STUDIES.map((b) => b.key);
    expect(keys).toEqual([
      'chen-2025',
      'puerto-santana-2022',
      'krayem-2026',
      'zhou-2024',
      'sharida-2023',
      'zhang-2026',
    ]);
  });

  it('matches all 6 missing benchmark studies', () => {
    // 1. Chen 2025 by DOI
    expect(
      findMissingBenchmarkMatch({
        doi: '10.1016/j.icheatmasstransfer.2025.109878',
        title: 'Cross-scale generative adversarial learning',
        year: 2025,
      })?.key
    ).toBe('chen-2025');

    // 2. Puerto-Santana 2022 by Title
    expect(
      findMissingBenchmarkMatch({
        title: 'Asymmetric HMMs for Online Ball-Bearing Health Assessments',
        year: 2022,
      })?.key
    ).toBe('puerto-santana-2022');

    // 3. Krayem 2026 by DOI
    expect(
      findMissingBenchmarkMatch({
        doi: '10.1016/j.enconman.2025.120880',
        title: 'Digital twin in ventilated office space',
        year: 2025,
      })?.key
    ).toBe('krayem-2026');

    // 4. Zhou 2024 by Title
    expect(
      findMissingBenchmarkMatch({
        title: 'A Federated Digital Twin Framework for UAVs-Based Mobile Scenarios',
        year: 2024,
      })?.key
    ).toBe('zhou-2024');

    // 5. Sharida 2023 by DOI
    expect(
      findMissingBenchmarkMatch({
        doi: 'https://doi.org/10.1109/OJIES.2023.3290169',
        title: 'Digital-Twin-Based Diagnosis',
        year: 2023,
      })?.key
    ).toBe('sharida-2023');

    // 6. Zhang 2026 by Title
    expect(
      findMissingBenchmarkMatch({
        title: 'Digital Twin-Based Endurance Prediction and Health Monitoring for Heterogeneous Mobile Manipulator',
        year: 2026,
      })?.key
    ).toBe('zhang-2026');
  });

  it('does not match arbitrary non-benchmark citations or empty titles', () => {
    expect(findMissingBenchmarkMatch({ title: '' })).toBeNull();
    expect(findMissingBenchmarkMatch({ title: '   ' })).toBeNull();
    expect(
      findMissingBenchmarkMatch({
        title: 'Random unrelated study on database indexing',
        year: 2023,
      })
    ).toBeNull();
    // Ratio check passes with Puerto-Santana (length 59), but sim < 0.90
    expect(
      findMissingBenchmarkMatch({
        title: 'Asymmetric HMMs for Online Fast-Torque Sensor Health Control',
        year: 2022,
      })
    ).toBeNull();
  });

  it('matches benchmark via fuzzy title >= 0.90', () => {
    expect(
      findMissingBenchmarkMatch({
        title: 'Asymmetric HMMs for Online Ball-Bearing Health Assessment', // singular Assessment -> fuzzy match
        year: 2022,
      })?.key
    ).toBe('puerto-santana-2022');
  });
});
