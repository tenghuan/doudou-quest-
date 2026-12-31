import type {
  PatternPaletteEntryDTO,
  PatternTier,
  PerlerPatternSummaryDTO,
} from '@doudou/shared';
import { NEW_TIER1_PATTERNS, type RawTierPattern } from './patternsTier1';
import { NEW_TIER2_PATTERNS } from './patternsTier2';
import { NEW_TIER3_PATTERNS } from './patternsTier3';
import { NEW_TIER4_PATTERNS } from './patternsTier4';

export type PatternPaletteEntry = PatternPaletteEntryDTO;

export interface PatternCellDef {
  x: number;
  y: number;
  colorKey: string;
  hex: string;
  label: string;
}

export interface PatternTierMeta {
  tier: PatternTier;
  label: string;
  unlockPoints: number;
}

export const PATTERN_TIERS: readonly PatternTierMeta[] = [
  { tier: 1, label: 'Lv.1 萌趣入门', unlockPoints: 0 },
  { tier: 2, label: 'Lv.2 手作进阶', unlockPoints: 50 },
  { tier: 3, label: 'Lv.3 创意达人', unlockPoints: 100 },
  { tier: 4, label: 'Lv.4 大师典藏', unlockPoints: 200 },
] as const;

const TIER_META_BY_ID = new Map<PatternTier, PatternTierMeta>(
  PATTERN_TIERS.map((meta) => [meta.tier, meta]),
);

export interface PerlerPatternDef {
  id: string;
  title: string;
  tier: PatternTier;
  tierLabel: string;
  unlockPoints: number;
  width: number;
  height: number;
  palette: Record<string, PatternPaletteEntry>;
  rows: string[];
  totalCells: number;
  cells: PatternCellDef[];
}

function buildPattern(raw: RawTierPattern, tier: PatternTier): PerlerPatternDef {
  const tierMeta = TIER_META_BY_ID.get(tier);
  if (!tierMeta) {
    throw new Error(`Unknown tier ${tier} for pattern "${raw.id}"`);
  }
  const height = raw.rows.length;
  const width = raw.rows[0]?.length ?? 0;
  const cells: PatternCellDef[] = [];

  for (let y = 0; y < height; y += 1) {
    const row = raw.rows[y];
    if (row.length !== width) {
      throw new Error(`Pattern "${raw.id}" row ${y} length ${row.length} !== ${width}`);
    }
    for (let x = 0; x < width; x += 1) {
      const ch = row[x];
      if (ch === '.') {
        continue;
      }
      const color = raw.palette[ch];
      if (!color) {
        throw new Error(`Pattern "${raw.id}" missing palette key "${ch}" at (${x}, ${y})`);
      }
      cells.push({
        x,
        y,
        colorKey: ch,
        hex: color.hex,
        label: color.label,
      });
    }
  }

  return {
    id: raw.id,
    title: raw.title,
    tier: tierMeta.tier,
    tierLabel: tierMeta.label,
    unlockPoints: tierMeta.unlockPoints,
    width,
    height,
    palette: raw.palette,
    rows: raw.rows,
    totalCells: cells.length,
    cells,
  };
}

// Preserve all 8 legacy patterns verbatim so existing canvas_progress rows stay 100% valid
const LEGACY_TIER1_PATTERNS: RawTierPattern[] = [
  {
    id: 'cat-paw',
    title: '小猫爪',
    palette: {
      C: { hex: '#FFF5EC', label: '奶白' },
      P: { hex: '#F4B6C2', label: '樱粉' },
      R: { hex: '#E78FA4', label: '玫瑰粉' },
    },
    rows: [
      '..PP..PP..',
      '..PR..RP..',
      'PP..CC..PP',
      'PR.CPPC.RP',
      '..CPPPPC..',
      '.CPPRRPPC.',
      '.CPPPPPPC.',
      '.CCPPPPCC.',
      '..CCPPCC..',
      '...CCCC...',
    ],
  },
  {
    id: 'strawberry-cake',
    title: '草莓蛋糕',
    palette: {
      G: { hex: '#8BB694', label: '薄荷绿' },
      R: { hex: '#E77C8E', label: '草莓红' },
      W: { hex: '#FFF9F2', label: '奶油白' },
      C: { hex: '#E9C89B', label: '蛋糕坯' },
      P: { hex: '#F6C8D0', label: '草莓夹心' },
      B: { hex: '#D4B28C', label: '托盘褐' },
    },
    rows: [
      '.....GG.....',
      '....RRRR....',
      '...RRRRRR...',
      '....RRRR....',
      '..WWWWWWWW..',
      '.WWWWWWWWWW.',
      '.WWWRWWWRWW.',
      '.WCCWWCCWWC.',
      '.CCCCCCCCCC.',
      '.PPPPPPPPPP.',
      '.CCCCCCCCCC.',
      '.BBBBBBBBBB.',
    ],
  },
  {
    id: 'rainbow-cloud',
    title: '彩虹云',
    palette: {
      R: { hex: '#F0A3A8', label: '柔粉红' },
      Y: { hex: '#F7DDA0', label: '奶油黄' },
      G: { hex: '#A8D1B5', label: '薄荷绿' },
      B: { hex: '#A2C7E5', label: '天空蓝' },
      V: { hex: '#CBB8E6', label: '薰衣草紫' },
      W: { hex: '#FAF8F5', label: '云朵白' },
      S: { hex: '#D8E1EC', label: '云影蓝' },
    },
    rows: [
      '...RRRRRR...',
      '..RRYYYYRR..',
      '.RRYYGGYYRR.',
      '.RYGGBBGGYR.',
      'RYGBBVVBBGYR',
      '..WW....WW..',
      '.WWWW..WWWW.',
      'WWWWWWWWWWWW',
      'WWSSWWWWSSWW',
      '.SSSWWWWSSS.',
    ],
  },
  {
    id: 'bunny',
    title: '小兔子',
    palette: {
      G: { hex: '#D8D0CA', label: '浅灰影' },
      W: { hex: '#FCF8F3', label: '软糯白' },
      P: { hex: '#F5BCC7', label: '耳内粉' },
      K: { hex: '#5A4E4C', label: '豆豆眼' },
      R: { hex: '#EB94A8', label: '小鼻子' },
    },
    rows: [
      '..GG....GG..',
      '.GWWG..GWWG.',
      '.GWPG..GPWG.',
      '.GWPG..GPWG.',
      '.GWWG..GWWG.',
      '..GWWWWWWG..',
      '.GWWWWWWWWG.',
      '.GWWKWWKWWG.',
      '.GWPWRRWPWG.',
      '.GWWWWWWWWG.',
      '..GWWWWWWG..',
      '...GGGGGG...',
    ],
  },
];

const LEGACY_TIER2_PATTERNS: RawTierPattern[] = [
  {
    id: 'shiba-inu',
    title: '柴犬',
    palette: {
      D: { hex: '#B8814B', label: '暖棕' },
      T: { hex: '#D9A46B', label: '柴犬黄' },
      W: { hex: '#FFF6E8', label: '奶油白' },
      K: { hex: '#5C4A3E', label: '可可棕' },
      P: { hex: '#F2A7B3', label: '腮红粉' },
    },
    rows: [
      '.DD......DD.',
      '.DTD....DTD.',
      '.TTTDDDDTTT.',
      '.TTTTTTTTTT.',
      '.TTWTTTTWTT.',
      '.TTKTTTTKTT.',
      'TTWWWWWWWWTT',
      'TWPWWKKWWPWT',
      '.TWWKWWKWWT.',
      '.TTWWWWWWTT.',
      '..TTTTTTTT..',
      '...WWWWWW...',
    ],
  },
  {
    id: 'matcha-pudding',
    title: '抹茶布丁',
    palette: {
      R: { hex: '#E78A98', label: '樱桃粉' },
      W: { hex: '#FFF9F0', label: '奶油白' },
      C: { hex: '#B88A5E', label: '焦糖棕' },
      L: { hex: '#C7E0C9', label: '浅抹茶' },
      M: { hex: '#A3C9A8', label: '抹茶绿' },
      D: { hex: '#7CA883', label: '深抹茶' },
      P: { hex: '#E5D8CA', label: '瓷盘米' },
    },
    rows: [
      '.....RR.....',
      '....RRRR....',
      '...WWWWWW...',
      '...CCCCCC...',
      '..CCCCCCCC..',
      '..CMCCCCMC..',
      '..LMMMMMMD..',
      '.LMMMMMMMMD.',
      '.LMMMLMMMMD.',
      '.LMMMMMMMMD.',
      'PPDDDDDDDDPP',
      '.PPPPPPPPPP.',
    ],
  },
  {
    id: 'sakura',
    title: '樱花',
    palette: {
      P: { hex: '#F6C1CE', label: '浅樱粉' },
      W: { hex: '#FFF4F6', label: '花瓣白' },
      R: { hex: '#EA96AD', label: '深樱粉' },
      Y: { hex: '#F5D687', label: '花蕊黄' },
      G: { hex: '#9FC4A5', label: '嫩叶绿' },
    },
    rows: [
      '...PP..PP...',
      '...PWWWWP...',
      'PP.PRRRRP.PP',
      'PWWPPRRPPWWP',
      'PRRRPYYPRRRP',
      '.PPYYYYYYPP.',
      '..PPRYYRPP..',
      '.PWWP..PWWP.',
      '.PRRP..PRRP.',
      '..PP.GG.PP..',
      '....GGGG....',
      '.....GG.....',
    ],
  },
  {
    id: 'star-whale',
    title: '星空鲸',
    palette: {
      Y: { hex: '#F6DC8C', label: '星光黄' },
      W: { hex: '#F5F2EB', label: '浪花白' },
      L: { hex: '#A8C6E3', label: '浅海蓝' },
      B: { hex: '#7B9EC7', label: '星空蓝' },
      D: { hex: '#5A769E', label: '深海蓝' },
      K: { hex: '#3B4D6B', label: '鲸鱼眼' },
    },
    rows: [
      '..Y...W..W....',
      '.....WW..WW...',
      '.......W......',
      '...BBBBBB...DD',
      '..BBBLBBYB..DD',
      '.BBBBBBBBBBDD.',
      '.BBBKBBBBBBDD.',
      '.BWWWWWWBBBD..',
      '..WWWWWWWWB...',
      '...DDDDDDD....',
      '.Y..........Y.',
      '......Y.......',
    ],
  },
];

export const CURATED_PATTERNS: PerlerPatternDef[] = [
  ...LEGACY_TIER1_PATTERNS.map((raw) => buildPattern(raw, 1)),
  ...NEW_TIER1_PATTERNS.map((raw) => buildPattern(raw, 1)),
  ...LEGACY_TIER2_PATTERNS.map((raw) => buildPattern(raw, 2)),
  ...NEW_TIER2_PATTERNS.map((raw) => buildPattern(raw, 2)),
  ...NEW_TIER3_PATTERNS.map((raw) => buildPattern(raw, 3)),
  ...NEW_TIER4_PATTERNS.map((raw) => buildPattern(raw, 4)),
];

const PATTERN_BY_ID = new Map(CURATED_PATTERNS.map((pattern) => [pattern.id, pattern]));

export function getPatternById(patternId: string): PerlerPatternDef | undefined {
  return PATTERN_BY_ID.get(patternId);
}

export function getPatternCellMap(pattern: PerlerPatternDef): Map<string, PatternCellDef> {
  return new Map(pattern.cells.map((cell) => [`${cell.x},${cell.y}`, cell]));
}

export function toPatternSummary(
  pattern: PerlerPatternDef,
  unlocked: boolean,
): PerlerPatternSummaryDTO {
  return {
    id: pattern.id,
    title: pattern.title,
    tier: pattern.tier,
    tierLabel: pattern.tierLabel,
    unlockPoints: pattern.unlockPoints,
    unlocked,
    width: pattern.width,
    height: pattern.height,
    palette: pattern.palette,
    rows: pattern.rows,
    totalCells: pattern.totalCells,
  };
}
