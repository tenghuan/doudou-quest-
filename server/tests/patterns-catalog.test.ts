import { describe, expect, it } from 'vitest';
import { CURATED_PATTERNS, PATTERN_TIERS, getPatternById, toPatternSummary } from '../src/beads/patterns';

describe('70-pattern 4-tier curated Perler bead catalog', () => {
  it('contains exactly 70 unique patterns across 4 tiers with exact thresholds and counts', () => {
    expect(CURATED_PATTERNS).toHaveLength(70);

    const ids = new Set(CURATED_PATTERNS.map((p) => p.id));
    expect(ids.size).toBe(70);

    expect(PATTERN_TIERS.map((t) => ({ tier: t.tier, unlockPoints: t.unlockPoints }))).toEqual([
      { tier: 1, unlockPoints: 0 },
      { tier: 2, unlockPoints: 50 },
      { tier: 3, unlockPoints: 100 },
      { tier: 4, unlockPoints: 200 },
    ]);

    const t1 = CURATED_PATTERNS.filter((p) => p.tier === 1);
    const t2 = CURATED_PATTERNS.filter((p) => p.tier === 2);
    const t3 = CURATED_PATTERNS.filter((p) => p.tier === 3);
    const t4 = CURATED_PATTERNS.filter((p) => p.tier === 4);

    expect(t1).toHaveLength(20);
    expect(t2).toHaveLength(20);
    expect(t3).toHaveLength(20);
    expect(t4).toHaveLength(10);

    for (const p of t1) {
      expect(p.unlockPoints).toBe(0);
      expect(p.width).toBeGreaterThanOrEqual(10);
      expect(p.width).toBeLessThanOrEqual(12);
      expect(p.height).toBeGreaterThanOrEqual(10);
      expect(p.height).toBeLessThanOrEqual(12);
      expect(p.totalCells).toBeGreaterThanOrEqual(25);
    }

    for (const p of t2) {
      expect(p.unlockPoints).toBe(50);
      expect(p.width).toBeGreaterThanOrEqual(12);
      expect(p.width).toBeLessThanOrEqual(16);
      expect(p.height).toBeGreaterThanOrEqual(12);
      expect(p.height).toBeLessThanOrEqual(16);
      expect(p.totalCells).toBeGreaterThanOrEqual(50);
    }

    for (const p of t3) {
      expect(p.unlockPoints).toBe(100);
      expect(p.width).toBe(30);
      expect(p.height).toBe(30);
      expect(p.totalCells, `Lv.3 pattern ${p.id} cell count`).toBeGreaterThanOrEqual(350);
      expect(p.totalCells, `Lv.3 pattern ${p.id} cell count`).toBeLessThanOrEqual(550);
    }

    for (const p of t4) {
      expect(p.unlockPoints).toBe(200);
      expect(p.width).toBe(50);
      expect(p.height).toBe(50);
      expect(p.totalCells, `Lv.4 pattern ${p.id} cell count`).toBeGreaterThanOrEqual(1000);
      expect(p.totalCells, `Lv.4 pattern ${p.id} cell count`).toBeLessThanOrEqual(1500);
    }
  });

  it('preserves all 8 legacy patterns verbatim in their assigned tiers and omits cells from wire summary', () => {
    const legacyT1 = [
      { id: 'cat-paw', width: 10, height: 10 },
      { id: 'strawberry-cake', width: 12, height: 12 },
      { id: 'rainbow-cloud', width: 12, height: 10 },
      { id: 'bunny', width: 12, height: 12 },
    ];
    const legacyT2 = [
      { id: 'shiba-inu', width: 12, height: 12 },
      { id: 'matcha-pudding', width: 12, height: 12 },
      { id: 'sakura', width: 12, height: 12 },
      { id: 'star-whale', width: 14, height: 12 },
    ];

    for (const item of legacyT1) {
      const p = getPatternById(item.id);
      expect(p).toBeDefined();
      expect(p?.tier).toBe(1);
      expect(p?.width).toBe(item.width);
      expect(p?.height).toBe(item.height);
    }

    for (const item of legacyT2) {
      const p = getPatternById(item.id);
      expect(p).toBeDefined();
      expect(p?.tier).toBe(2);
      expect(p?.width).toBe(item.width);
      expect(p?.height).toBe(item.height);
    }

    const summary = toPatternSummary(getPatternById('cat-paw')!, true);
    expect(summary.unlocked).toBe(true);
    expect('cells' in summary).toBe(false);
    expect(summary.rows).toHaveLength(10);
  });
});
