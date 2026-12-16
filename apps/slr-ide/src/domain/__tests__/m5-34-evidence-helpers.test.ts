import { describe, expect, it } from 'vitest';
import {
  addNewEvidenceToField,
  countEvidenceReferences,
  linkExistingEvidenceToField,
  nextEvidenceId,
  pruneEmptyOrOrphanEvidence,
  unlinkEvidenceFromField,
  updateEvidenceItem,
} from '../coding/evidence-helpers';
import type { Stage4Payload } from '../coding/types';

describe('M5.34 multi-quote evidence-helpers', () => {
  it('supports adding multiple quotes per item and per scalar field, citing shared quotes, unlinking, and pruning', () => {
    let payload: Stage4Payload = {
      evidence: [],
      fields: {
        hardware_units: { status: 'CODED', items: [{ unit_id: 'H1', evidence_ids: [] }] },
      },
    };

    expect(nextEvidenceId([])).toBe('E1');

    // Add 2 quotes to hardware_units item 0
    const r1 = addNewEvidenceToField(payload, 'hardware_units', 0, { quote: 'Quote one', location: 'Sec 3' });
    payload = r1.payload;
    const r2 = addNewEvidenceToField(payload, 'hardware_units', 0, { quote: 'Quote two', location: 'Table 1' });
    payload = r2.payload;
    expect(r1.evidenceId).toBe('E1');
    expect(r2.evidenceId).toBe('E2');
    expect((payload.fields.hardware_units as { items: Array<{ evidence_ids: string[] }> }).items[0]!.evidence_ids).toEqual(['E1', 'E2']);

    // Add quote to scalar field & cite E1 as shared
    const r3 = addNewEvidenceToField(payload, 'twin_label', undefined, { quote: 'Digital twin', location: 'Sec 1' });
    payload = linkExistingEvidenceToField(r3.payload, 'E1', 'twin_label');
    expect(countEvidenceReferences(payload, 'E1')).toBe(2);

    // Unlink E1 from twin_label -> E1 remains because hardware_units still cites it
    payload = unlinkEvidenceFromField(payload, 'E1', 'twin_label');
    expect(payload.evidence.some((e) => e.id === 'E1')).toBe(true);

    // Unlink E2 from hardware_units -> E2 removed completely because ref count drops to 0
    payload = unlinkEvidenceFromField(payload, 'E2', 'hardware_units', 0);
    expect(payload.evidence.some((e) => e.id === 'E2')).toBe(false);

    // Update quote clears stale verification
    payload = updateEvidenceItem({ ...payload, evidence: payload.evidence.map((e) => ({ ...e, quote_verified: 'EXACT', page: 3 })) }, 'E1', { quote: 'Updated quote' });
    expect(payload.evidence.find((e) => e.id === 'E1')?.quote_verified).toBeUndefined();

    // Prune empty placeholder quote
    const withEmpty = addNewEvidenceToField(payload, 'twin_label').payload;
    const pruned = pruneEmptyOrOrphanEvidence(withEmpty);
    expect(pruned.evidence.length).toBe(2);

    // Edge cases: itemIndex on missing item_list, scalar on item_list field, linking unknown id
    const addedItemMissing = addNewEvidenceToField({ evidence: [], fields: {} }, 'hardware_units', 0, { quote: 'q', location: 'l' });
    expect(addedItemMissing.payload.fields['hardware_units']).toEqual({ status: 'CODED', items: [] });
    expect(linkExistingEvidenceToField(pruned, 'NON_EXISTENT', 'twin_label')).toBe(pruned);
    expect(linkExistingEvidenceToField(pruned, 'E1', 'hardware_units')).toBe(pruned);

    // Multi-item list update (idx !== itemIndex branch) and entry without evidence_ids
    const twoItemsPayload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'q1', location: 'p1' }],
      fields: {
        hardware_units: { status: 'CODED', items: [{ unit_id: 'H1', evidence_ids: ['E1'] }, { unit_id: 'H2', evidence_ids: [] }] },
        legacy_raw: {} as never,
      },
    };
    const updatedTwo = addNewEvidenceToField(twoItemsPayload, 'hardware_units', 1, { quote: 'q2', location: 'p2' });
    const cleanedTwo = pruneEmptyOrOrphanEvidence(updatedTwo.payload);
    expect(cleanedTwo.evidence.length).toBe(2);

    // Unlink when still referenced elsewhere; update with no changes / location only; prune with undefined fields
    const sharedPayload: Stage4Payload = {
      evidence: [{ id: 'E1', quote: 'q1', location: 'p1' }],
      fields: {
        twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] },
        domain: { codes: ['MANUF'], evidence_ids: ['E1'] },
      },
    };
    const stillRef = unlinkEvidenceFromField(sharedPayload, 'E1', 'twin_label');
    expect(stillRef.evidence).toHaveLength(1);
    expect(linkExistingEvidenceToField(sharedPayload, 'E1', 'domain')).toEqual(sharedPayload);
    expect(unlinkEvidenceFromField({ fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } } } as never, 'E1', 'twin_label').evidence).toEqual([]);
    expect(updateEvidenceItem({ fields: {} } as never, 'E1', { quote: 'x' }).evidence).toEqual([]);
    expect(nextEvidenceId([{ id: 'custom', quote: 'q', location: 'l' }, { id: 'E5', quote: 'q', location: 'l' }, { id: 'E2', quote: 'q', location: 'l' }])).toBe('E6');
    expect(countEvidenceReferences({ fields: { empty: undefined as never, list: { status: 'CODED', items: [{ unit_id: 'H1' } as never] }, scalar: { codes: [] } as never } } as never, 'E1')).toBe(0);
    expect(countEvidenceReferences({} as never, 'E1')).toBe(0);
    expect(addNewEvidenceToField({ fields: { twin_label: { codes: ['DT_SELF'], evidence_ids: ['E1'] } } } as never, 'twin_label').payload.fields['twin_label']).toEqual({ codes: ['DT_SELF'], evidence_ids: ['E1'] });
    expect(linkExistingEvidenceToField({ fields: {} } as never, 'E1', 'twin_label').evidence).toBeUndefined();
    expect(pruneEmptyOrOrphanEvidence({ evidence: [{ id: 'E1', quote: 'q', location: 'l' }], fields: { tw: { codes: ['DT_SELF'], evidence_ids: undefined } as never } }).evidence).toEqual([]);
    expect(addNewEvidenceToField({ evidence: [] } as never, 'twin_label').evidenceId).toBe('E1');
    expect(addNewEvidenceToField({ evidence: [], fields: { hw: { status: 'CODED', items: [{ unit_id: 'H1' } as never] } } }, 'hw', 0).evidenceId).toBe('E1');
    expect(addNewEvidenceToField({ evidence: [], fields: { twin_label: { codes: ['DT_SELF'] } as never } }, 'twin_label').evidenceId).toBe('E1');
    expect(updateEvidenceItem(sharedPayload, 'E1', {}).evidence[0]!.quote).toBe('q1');
    expect(updateEvidenceItem(sharedPayload, 'E1', { location: 'p2' }).evidence[0]!.location).toBe('p2');
    const prunedEmpty = pruneEmptyOrOrphanEvidence({} as unknown as Stage4Payload);
    expect(prunedEmpty.evidence).toEqual([]);
    const prunedUndefEntry = pruneEmptyOrOrphanEvidence({
      evidence: [{ id: 'E1', quote: 'q1', location: 'p1' }],
      fields: {
        bad: undefined as never,
        hw: { status: 'CODED', items: [{ unit_id: 'H1' } as never] },
        tw: { codes: ['DT_SELF'] } as never,
      },
    });
    expect(prunedUndefEntry.evidence).toEqual([]);
  });
});
