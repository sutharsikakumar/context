import { describe, it, expect } from 'vitest';
import {
  applyEvidenceBatch,
  applyObservation,
  computeInferredStatus,
  drift,
  ema,
  initialBeliefState,
  type BeliefState,
  type EvidenceObservation,
} from '../../supabase/functions/_shared/profile/promotion.ts';
import {
  BELIEF_SCORE_ALPHA_SHORT_TERM,
  BELIEF_SCORE_BETA_LONG_TERM,
  PROMOTION_RULES,
} from '../../supabase/functions/_shared/contracts/index.ts';

function obs(over: Partial<EvidenceObservation> = {}): EvidenceObservation {
  return {
    computedWeight: 0.3,
    polarity: 1,
    ownershipConfidence: 0.8,
    observedAt: '2026-07-01T00:00:00.000Z',
    ...over,
  };
}

describe('ema + drift', () => {
  it('ema matches alpha*x + (1-alpha)*prev', () => {
    expect(ema(0, 1, BELIEF_SCORE_ALPHA_SHORT_TERM)).toBeCloseTo(0.35, 10);
    expect(ema(1, 0, BELIEF_SCORE_BETA_LONG_TERM)).toBeCloseTo(0.92, 10);
  });

  it('short-term moves faster than long-term for the same input', () => {
    const s = applyObservation(initialBeliefState(), obs({ computedWeight: 1 }));
    expect(s.shortTermScore).toBeGreaterThan(s.longTermScore);
    expect(drift(s)).toBeGreaterThan(0);
  });
});

describe('promotion thresholds', () => {
  function supportOverDays(days: string[]): BeliefState {
    let s = initialBeliefState();
    for (const d of days) {
      s = applyObservation(s, obs({ observedAt: d, computedWeight: 0.3 }));
    }
    return s;
  }

  it('one passive save stays candidate', () => {
    const s = supportOverDays(['2026-07-01T00:00:00Z']);
    expect(s.status).toBe('candidate');
  });

  it('3 supporting over 2 distinct days → emerging', () => {
    const s = supportOverDays([
      '2026-07-01T00:00:00Z',
      '2026-07-01T05:00:00Z',
      '2026-07-02T00:00:00Z',
    ]);
    expect(s.supportingEvidenceCount).toBe(3);
    expect(s.supportingDays.length).toBe(2);
    expect(s.status).toBe('emerging');
  });

  it('5 supporting over 3 days with high ownership → active', () => {
    const s = supportOverDays([
      '2026-07-01T00:00:00Z',
      '2026-07-01T06:00:00Z',
      '2026-07-02T00:00:00Z',
      '2026-07-02T06:00:00Z',
      '2026-07-03T00:00:00Z',
    ]);
    expect(s.supportingEvidenceCount).toBe(5);
    expect(s.supportingDays.length).toBe(3);
    expect(s.status).toBe('active');
  });

  it('does not reach active when ownership confidence is low', () => {
    let s = initialBeliefState();
    for (const d of [
      '2026-07-01T00:00:00Z', '2026-07-01T06:00:00Z', '2026-07-02T00:00:00Z',
      '2026-07-02T06:00:00Z', '2026-07-03T00:00:00Z',
    ]) {
      s = applyObservation(s, obs({ observedAt: d, computedWeight: 0.3, ownershipConfidence: 0.4 }));
    }
    expect(s.status).not.toBe('active');
    expect(s.status).toBe('emerging');
  });
});

describe('explicit user signals', () => {
  it('explicit confirmation → active immediately', () => {
    const s = applyObservation(initialBeliefState(), obs({ explicit: 'confirmed', computedWeight: 1 }));
    expect(s.status).toBe('active');
  });

  it('explicit rejection → rejected_by_user and sticky against weak evidence', () => {
    const rejected = applyObservation(initialBeliefState(), obs({ explicit: 'rejected', polarity: -1, computedWeight: -1 }));
    expect(rejected.status).toBe('rejected_by_user');
    const afterWeak = applyObservation(rejected, obs({ computedWeight: 0.2 }));
    expect(afterWeak.status).toBe('rejected_by_user');
  });

  it('strong new evidence can reactivate a rejected belief to emerging', () => {
    const rejected = applyObservation(initialBeliefState(), obs({ explicit: 'rejected', polarity: -1, computedWeight: -1 }));
    const afterStrong = applyObservation(rejected, obs({ computedWeight: 0.7 }));
    expect(afterStrong.status).toBe('emerging');
  });
});

describe('contested + shifting overlays', () => {
  it('marks contested when supporting and contradicting coexist', () => {
    let s = initialBeliefState();
    for (const d of ['2026-07-01T00:00:00Z', '2026-07-02T00:00:00Z', '2026-07-03T00:00:00Z']) {
      s = applyObservation(s, obs({ observedAt: d, computedWeight: 0.3 }));
    }
    s = applyObservation(s, obs({ polarity: -1, computedWeight: -0.3, observedAt: '2026-07-04T00:00:00Z' }));
    s = applyObservation(s, obs({ polarity: -1, computedWeight: -0.3, observedAt: '2026-07-05T00:00:00Z' }));
    expect(s.contradictingEvidenceCount).toBe(2);
    expect(s.status).toBe('contested');
  });

  it('computeInferredStatus returns shifting under high drift with repeated evidence', () => {
    const state: BeliefState = {
      ...initialBeliefState(),
      shortTermScore: 0.9,
      longTermScore: 0.2,
      supportingEvidenceCount: PROMOTION_RULES.emerging.minSupportingSaves,
      supportingDays: ['2026-07-01', '2026-07-02'],
      ownershipConfidenceSum: 3 * 0.8,
    };
    expect(computeInferredStatus(state, { recentRepeated: true })).toBe('shifting');
  });
});

describe('applyEvidenceBatch', () => {
  it('folds a batch and derives recentRepeated internally', () => {
    const batch = [
      obs({ observedAt: '2026-07-01T00:00:00Z' }),
      obs({ observedAt: '2026-07-02T00:00:00Z' }),
      obs({ observedAt: '2026-07-03T00:00:00Z' }),
    ];
    const s = applyEvidenceBatch(initialBeliefState(), batch);
    expect(s.supportingEvidenceCount).toBe(3);
    expect(s.supportingDays.length).toBe(3);
  });
});
