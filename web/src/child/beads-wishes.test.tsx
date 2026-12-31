import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { CanvasProgressDTO, RealtimeEvent, WishDTO } from '@doudou/shared';
import {
  api,
  type CanvasStateResponse,
  type ListWishesResponse,
  type PerlerPatternDTO,
} from '../lib/api';
import { ChildLayout } from './ChildLayout';
import { BeadCanvasPage } from './beads/BeadCanvasPage';
import { ChildWishlistPage } from './wishes/ChildWishlistPage';

const wsAnyHandlers = new Set<(event: RealtimeEvent) => void>();

vi.mock('../lib/wsClient', () => ({
  createWsClient: vi.fn(() => ({
    on: () => () => {},
    onAny: (handler: (event: RealtimeEvent) => void) => {
      wsAnyHandlers.add(handler);
      return () => wsAnyHandlers.delete(handler);
    },
    onStateChange: () => () => {},
    getState: () => 'open',
    close: vi.fn(),
  })),
}));

vi.mock('../lib/pwaSupport', () => ({
  getPwaCapabilities: () => ({
    isSecureContext: false,
    canPush: false,
    canWakeLock: false,
    isStandalone: false,
    statusHint: 'HTTP 过渡提示',
  }),
  subscribeChildPush: vi.fn(),
}));

const mockCompressImage = vi.fn(async (file: File) => new Blob([file], { type: 'image/jpeg' }));
vi.mock('../lib/imageCompress', () => ({
  compressImage: (file: File) => mockCompressImage(file),
}));

function emitWsEvent(event: RealtimeEvent) {
  wsAnyHandlers.forEach((fn) => fn(event));
}

function makeSimplePattern(id: string, title: string, rows: string[]): PerlerPatternDTO {
  const palette = {
    P: { hex: '#F4B6C2', label: '樱粉' },
    C: { hex: '#FFF5EC', label: '奶白' },
    G: { hex: '#A8D1B5', label: '薄荷绿' },
  };
  const cells: PerlerPatternDTO['cells'] = [];
  for (let y = 0; y < rows.length; y += 1) {
    for (let x = 0; x < rows[y].length; x += 1) {
      const ch = rows[y][x];
      if (ch === '.') continue;
      const entry = palette[ch as keyof typeof palette];
      cells.push({ x, y, colorKey: ch, hex: entry.hex, label: entry.label });
    }
  }
  return {
    id,
    title,
    width: rows[0]?.length ?? 0,
    height: rows.length,
    palette,
    rows,
    totalCells: cells.length,
    cells,
  };
}

const PATTERN_HEART = makeSimplePattern('mini-heart', '小爱心', [
  'P.P',
  'PPP',
  '.P.',
]); // 6 cells: (0,0),(2,0),(0,1),(1,1),(2,1),(1,2)

const PATTERN_STAR = makeSimplePattern('mini-star', '小星星', [
  '.C.',
  'CCC',
  '.C.',
]); // 5 cells

const PATTERN_LEAF = makeSimplePattern('mini-leaf', '小叶子', [
  '.G',
  'GG',
]); // 3 cells

function makeCanvasState(overrides: Partial<CanvasStateResponse> = {}): CanvasStateResponse {
  const activeProgress: CanvasProgressDTO = {
    patternId: PATTERN_HEART.id,
    placedCells: [{ x: 0, y: 0, sparkle: true }],
    completedAt: null,
    isActive: true,
    updatedAt: '2026-12-25T10:00:00+08:00',
  };
  const completedLeaf: CanvasProgressDTO = {
    patternId: PATTERN_LEAF.id,
    placedCells: [
      { x: 1, y: 0, sparkle: true },
      { x: 0, y: 1, sparkle: false },
      { x: 1, y: 1, sparkle: true },
    ],
    completedAt: '2026-12-24T19:30:00+08:00',
    isActive: false,
    updatedAt: '2026-12-24T19:30:00+08:00',
  };
  return {
    wallet: {
      totalBaseBeadsEarned: 10,
      totalRareBeadsEarned: 4,
      placedBaseBeads: 2,
      placedRareBeads: 2,
      availableBaseBeads: 8,
      availableRareBeads: 2,
      totalWishPointsEarned: 35,
      spentWishPoints: 0,
      rolledBackWishPoints: 0,
      wishPointsBalance: 35,
    },
    patterns: [PATTERN_HEART, PATTERN_STAR, PATTERN_LEAF],
    activePatternId: PATTERN_HEART.id,
    activeProgress,
    progressList: [activeProgress, completedLeaf],
    gallery: [completedLeaf],
    ...overrides,
  };
}

function makeWish(overrides: Partial<WishDTO> = {}): WishDTO {
  return {
    id: 'wish-1',
    title: '奶油风贴纸套装',
    note: '想要淡紫色系列',
    imageUrl: null,
    status: 'approved',
    costPoints: 40,
    parentNote: null,
    isPinned: false,
    createdAt: '2026-12-20T10:00:00+08:00',
    reviewedAt: '2026-12-20T11:00:00+08:00',
    redeemedAt: null,
    fulfilledAt: null,
    ...overrides,
  };
}

function renderBeadsRoute() {
  return render(
    <MemoryRouter initialEntries={['/child/beads']}>
      <Routes>
        <Route path="/child" element={<ChildLayout />}>
          <Route path="beads" element={<BeadCanvasPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

function renderWishesRoute() {
  return render(
    <MemoryRouter initialEntries={['/child/wishes']}>
      <Routes>
        <Route path="/child" element={<ChildLayout />}>
          <Route path="wishes" element={<ChildWishlistPage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('Perler-bead canvas and child wishlist UI', () => {
  beforeEach(() => {
    wsAnyHandlers.clear();
    mockCompressImage.mockClear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('renders pegboard cells, places available beads on click, and updates remaining pouch count without changing wish points', async () => {
    const initialState = makeCanvasState();
    vi.spyOn(api, 'getBeadState').mockResolvedValue(initialState);

    const nextProgress: CanvasProgressDTO = {
      ...initialState.activeProgress!,
      placedCells: [
        { x: 0, y: 0, sparkle: true },
        { x: 2, y: 0, sparkle: false },
      ],
    };
    const nextState: CanvasStateResponse = {
      ...initialState,
      wallet: {
        ...initialState.wallet,
        placedBaseBeads: 3,
        availableBaseBeads: 7,
        wishPointsBalance: 35,
      },
      activeProgress: nextProgress,
      progressList: [nextProgress, initialState.gallery[0]],
    };
    const placeSpy = vi.spyOn(api, 'placeBeads').mockResolvedValue({
      patternId: PATTERN_HEART.id,
      placedCells: nextProgress.placedCells,
      completedAt: null,
      completedNow: false,
      state: nextState,
    });

    renderBeadsRoute();

    // Pouch stats & reassuring badge
    expect(await screen.findByRole('heading', { name: '小爱心', level: 2 })).toBeInTheDocument();
    expect(
      screen.getByText('拼图只用豆袋里的拼豆，不会扣除心愿积分（当前心愿积分：35）'),
    ).toBeInTheDocument();
    expect(screen.getByTestId('pouch-base-count')).toHaveTextContent('8');
    expect(screen.getByTestId('pouch-rare-count')).toHaveTextContent('2');
    expect(screen.getByText('1 / 6')).toBeInTheDocument();

    // Already placed sparkle bead shows sparkle attribute
    expect(screen.getByTestId('peg-placed-0-0')).toHaveAttribute('data-sparkle', 'true');

    // Click an unfilled peg slot (2, 0)
    fireEvent.click(screen.getByTestId('peg-2-0'));

    await waitFor(() => {
      expect(placeSpy).toHaveBeenCalledWith([{ x: 2, y: 0, sparkle: false }], PATTERN_HEART.id);
    });

    expect(await screen.findByTestId('peg-placed-2-0')).toBeInTheDocument();
    expect(screen.getByTestId('pouch-base-count')).toHaveTextContent('7');
    expect(screen.getByTestId('pouch-rare-count')).toHaveTextContent('2');
    expect(screen.getByText('2 / 6')).toBeInTheDocument();
    // Wish points remain unchanged
    expect(
      screen.getByText('拼图只用豆袋里的拼豆，不会扣除心愿积分（当前心愿积分：35）'),
    ).toBeInTheDocument();
  });

  it('supports batch fill button to finish a pattern and switches to gallery tab showing completed artwork', async () => {
    const initialState = makeCanvasState({
      wallet: {
        totalBaseBeadsEarned: 10,
        totalRareBeadsEarned: 4,
        placedBaseBeads: 2,
        placedRareBeads: 2,
        availableBaseBeads: 8,
        availableRareBeads: 2,
        totalWishPointsEarned: 35,
        spentWishPoints: 0,
        rolledBackWishPoints: 0,
        wishPointsBalance: 35,
      },
    });
    vi.spyOn(api, 'getBeadState').mockResolvedValue(initialState);

    const completedHeart: CanvasProgressDTO = {
      patternId: PATTERN_HEART.id,
      placedCells: [
        { x: 0, y: 0, sparkle: true },
        { x: 2, y: 0, sparkle: false },
        { x: 0, y: 1, sparkle: false },
        { x: 1, y: 1, sparkle: false },
        { x: 2, y: 1, sparkle: false },
        { x: 1, y: 2, sparkle: false },
      ],
      completedAt: '2026-12-25T18:00:00+08:00',
      isActive: false,
      updatedAt: '2026-12-25T18:00:00+08:00',
    };

    const placeSpy = vi.spyOn(api, 'placeBeads').mockResolvedValue({
      patternId: PATTERN_HEART.id,
      placedCells: completedHeart.placedCells,
      completedAt: completedHeart.completedAt,
      completedNow: true,
      state: {
        ...initialState,
        wallet: {
          ...initialState.wallet,
          placedBaseBeads: 7,
          availableBaseBeads: 3,
        },
        activePatternId: null,
        activeProgress: null,
        progressList: [completedHeart, initialState.gallery[0]],
        gallery: [completedHeart, initialState.gallery[0]],
      },
    });

    const selectSpy = vi.spyOn(api, 'selectPattern').mockResolvedValue({
      ...initialState,
      activePatternId: PATTERN_STAR.id,
      activeProgress: {
        patternId: PATTERN_STAR.id,
        placedCells: [],
        completedAt: null,
        isActive: true,
        updatedAt: '2026-12-25T18:01:00+08:00',
      },
      gallery: [completedHeart, initialState.gallery[0]],
    });

    renderBeadsRoute();
    await screen.findByRole('heading', { name: '小爱心', level: 2 });

    // Remaining unfilled = 5, available base = 8 -> 一键填 5 颗
    const batchBtn = screen.getByRole('button', { name: '一键填 5 颗' });
    fireEvent.click(batchBtn);

    await waitFor(() => {
      expect(placeSpy).toHaveBeenCalledWith(
        [
          { x: 2, y: 0, sparkle: false },
          { x: 0, y: 1, sparkle: false },
          { x: 1, y: 1, sparkle: false },
          { x: 2, y: 1, sparkle: false },
          { x: 1, y: 2, sparkle: false },
        ],
        PATTERN_HEART.id,
      );
    });

    expect(await screen.findByText(/作品完成啦/)).toBeInTheDocument();

    // Open Gallery tab
    fireEvent.click(screen.getByRole('tab', { name: /我的作品墙 \(2\)/ }));
    const galleryPanel = screen.getByRole('tabpanel');
    expect(within(galleryPanel).getByText('小叶子')).toBeInTheDocument();
    expect(within(galleryPanel).getByText(/2 颗闪光豆/)).toBeInTheDocument();
    expect(within(galleryPanel).getByText(/12月24日/)).toBeInTheDocument();

    // Switch back to canvas tab and choose another unfinished pattern
    fireEvent.click(screen.getByRole('tab', { name: '拼豆画板' }));
    fireEvent.click(screen.getByRole('button', { name: /选择图纸 小星星/ }));
    await waitFor(() => {
      expect(selectSpy).toHaveBeenCalledWith(PATTERN_STAR.id);
    });
  });

  it('auto-switches bead type when active pool hits zero', async () => {
    const state = makeCanvasState({
      wallet: {
        totalBaseBeadsEarned: 2,
        totalRareBeadsEarned: 4,
        placedBaseBeads: 2,
        placedRareBeads: 1,
        availableBaseBeads: 0,
        availableRareBeads: 3,
        totalWishPointsEarned: 15,
        spentWishPoints: 0,
        rolledBackWishPoints: 0,
        wishPointsBalance: 15,
      },
    });
    vi.spyOn(api, 'getBeadState').mockResolvedValue(state);
    const placeSpy = vi.spyOn(api, 'placeBeads').mockResolvedValue({
      patternId: PATTERN_HEART.id,
      placedCells: [
        { x: 0, y: 0, sparkle: true },
        { x: 2, y: 0, sparkle: true },
      ],
      completedAt: null,
      completedNow: false,
      state: {
        ...state,
        wallet: {
          ...state.wallet,
          placedRareBeads: 2,
          availableRareBeads: 2,
        },
        activeProgress: {
          ...state.activeProgress!,
          placedCells: [
            { x: 0, y: 0, sparkle: true },
            { x: 2, y: 0, sparkle: true },
          ],
        },
      },
    });

    renderBeadsRoute();
    await screen.findByRole('heading', { name: '小爱心', level: 2 });

    const pouchSection = screen.getByRole('region', { name: '拼豆豆袋' });
    const rareBtn = within(pouchSection).getByRole('button', { name: /闪光豆/ });
    expect(rareBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByTestId('peg-2-0'));
    await waitFor(() => {
      expect(placeSpy).toHaveBeenCalledWith([{ x: 2, y: 0, sparkle: true }], PATTERN_HEART.id);
    });
  });

  it('supports sparkle custom color picker (locked on place), clears customColor on base bead, and shows 4-tier tabs with locked progress', async () => {
    const lv2Locked: PerlerPatternDTO = {
      ...PATTERN_STAR,
      id: 'lv2-locked',
      title: '奶油小熊',
      tier: 2,
      tierLabel: 'Lv.2 手作进阶',
      unlockPoints: 50,
      unlocked: false,
    };
    const state = makeCanvasState({
      patterns: [
        { ...PATTERN_HEART, tier: 1, tierLabel: 'Lv.1 萌趣入门', unlockPoints: 0, unlocked: true },
        lv2Locked,
      ],
      tiers: [
        { tier: 1, label: 'Lv.1 萌趣入门', unlockPoints: 0, unlocked: true, totalCount: 20, completedCount: 0, remainingPoints: 0 },
        { tier: 2, label: 'Lv.2 手作进阶', unlockPoints: 50, unlocked: false, totalCount: 20, completedCount: 0, remainingPoints: 30 },
        { tier: 3, label: 'Lv.3 创意达人', unlockPoints: 100, unlocked: false, totalCount: 20, completedCount: 0, remainingPoints: 80 },
        { tier: 4, label: 'Lv.4 大师典藏', unlockPoints: 200, unlocked: false, totalCount: 10, completedCount: 0, remainingPoints: 180 },
      ],
    });
    vi.spyOn(api, 'getBeadState').mockResolvedValue(state);
    const selectSpy = vi.spyOn(api, 'selectPattern');
    const placeSpy = vi
      .spyOn(api, 'placeBeads')
      .mockResolvedValueOnce({
        patternId: PATTERN_HEART.id,
        placedCells: [
          { x: 0, y: 0, sparkle: true },
          { x: 2, y: 0, sparkle: true, customColor: '#FF85B3' },
        ],
        completedAt: null,
        completedNow: false,
        state: {
          ...state,
          wallet: { ...state.wallet, availableRareBeads: 1 },
          activeProgress: {
            ...state.activeProgress!,
            placedCells: [
              { x: 0, y: 0, sparkle: true },
              { x: 2, y: 0, sparkle: true, customColor: '#FF85B3' },
            ],
          },
        },
      })
      .mockResolvedValueOnce({
        patternId: PATTERN_HEART.id,
        placedCells: [
          { x: 0, y: 0, sparkle: true },
          { x: 2, y: 0, sparkle: true, customColor: '#FF85B3' },
          { x: 0, y: 1, sparkle: false },
        ],
        completedAt: null,
        completedNow: false,
        state: {
          ...state,
          wallet: { ...state.wallet, availableBaseBeads: 7, availableRareBeads: 1 },
          activeProgress: {
            ...state.activeProgress!,
            placedCells: [
              { x: 0, y: 0, sparkle: true },
              { x: 2, y: 0, sparkle: true, customColor: '#FF85B3' },
              { x: 0, y: 1, sparkle: false },
            ],
          },
        },
      });

    renderBeadsRoute();
    await screen.findByRole('heading', { name: '小爱心', level: 2 });

    // Switch to 闪光豆 -> color picker appears with lock hint
    const pouchSection = screen.getByRole('region', { name: '拼豆豆袋' });
    fireEvent.click(within(pouchSection).getByRole('button', { name: /闪光豆/ }));
    expect(screen.getByText(/不能再改/)).toBeInTheDocument();

    // Pick swatch #FF85B3 and place on (2, 0)
    fireEvent.click(screen.getByRole('button', { name: /樱花粉/ }));
    fireEvent.click(screen.getByTestId('peg-2-0'));
    await waitFor(() => {
      expect(placeSpy).toHaveBeenNthCalledWith(
        1,
        [{ x: 2, y: 0, sparkle: true, customColor: '#FF85B3' }],
        PATTERN_HEART.id,
      );
    });
    expect(await screen.findByTestId('peg-placed-2-0')).toHaveAttribute(
      'data-custom-color',
      '#FF85B3',
    );

    // Switch back to 普通豆 -> color bar hides & placement must NOT leak customColor
    fireEvent.click(within(pouchSection).getByRole('button', { name: /普通豆/ }));
    fireEvent.click(screen.getByTestId('peg-0-1'));
    await waitFor(() => {
      expect(placeSpy).toHaveBeenNthCalledWith(
        2,
        [{ x: 0, y: 1, sparkle: false }],
        PATTERN_HEART.id,
      );
    });

    // Switch to locked Lv.2 tab -> shows remaining points banner & tapping locked card does not call selectPattern
    fireEvent.click(screen.getByRole('button', { name: /Lv\.2/ }));
    expect(screen.getByText(/再赚 30 分/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /奶油小熊/ }));
    expect(selectSpy).not.toHaveBeenCalled();
  });

  it('renders zoomable canvas board for 30x30 patterns with tap-to-place, drag-pan disambiguation, and 50-bead batch fill', async () => {
    const rows30 = Array.from({ length: 30 }, () => 'P'.repeat(30));
    const bigPattern: PerlerPatternDTO = {
      id: 't3-big-test',
      title: '测试大图',
      tier: 3,
      tierLabel: 'Lv.3 创意达人',
      unlockPoints: 100,
      unlocked: true,
      width: 30,
      height: 30,
      palette: { P: { hex: '#F4B6C2', label: '樱粉' } },
      rows: rows30,
      totalCells: 900,
    };
    const bigState = makeCanvasState({
      wallet: {
        totalBaseBeadsEarned: 80,
        totalRareBeadsEarned: 5,
        placedBaseBeads: 0,
        placedRareBeads: 0,
        availableBaseBeads: 80,
        availableRareBeads: 5,
        totalWishPointsEarned: 120,
        spentWishPoints: 0,
        rolledBackWishPoints: 0,
        wishPointsBalance: 120,
      },
      patterns: [bigPattern],
      activePatternId: bigPattern.id,
      activeProgress: {
        patternId: bigPattern.id,
        placedCells: [],
        completedAt: null,
        isActive: true,
        updatedAt: '2026-12-31T10:00:00+08:00',
      },
      progressList: [
        {
          patternId: bigPattern.id,
          placedCells: [],
          completedAt: null,
          isActive: true,
          updatedAt: '2026-12-31T10:00:00+08:00',
        },
      ],
      gallery: [],
    });
    vi.spyOn(api, 'getBeadState').mockResolvedValue(bigState);
    const placeSpy = vi.spyOn(api, 'placeBeads').mockResolvedValue({
      patternId: bigPattern.id,
      placedCells: [{ x: 0, y: 0, sparkle: false }],
      completedAt: null,
      completedNow: false,
      state: bigState,
    });

    renderBeadsRoute();
    await screen.findByRole('heading', { name: '测试大图', level: 2 });

    // Large board batch-fill cap is 50 (not 10)
    expect(screen.getByRole('button', { name: '一键填 50 颗' })).toBeInTheDocument();

    // Canvas board & zoom controls present
    const canvas = screen.getByTestId('pixel-board-canvas') as HTMLCanvasElement;
    expect(canvas).toBeInTheDocument();
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 300,
      height: 300,
      right: 300,
      bottom: 300,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    // Zoom in button works
    fireEvent.click(screen.getByRole('button', { name: '放大画板' }));
    expect(screen.getByRole('button', { name: '重置画板缩放' })).toHaveTextContent('150%');
    fireEvent.click(screen.getByRole('button', { name: '重置画板缩放' }));
    expect(screen.getByRole('button', { name: '重置画板缩放' })).toHaveTextContent('100%');

    // Drag (>8px) must NOT place a bead
    fireEvent(canvas, new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
    fireEvent(canvas, new MouseEvent('pointermove', { bubbles: true, clientX: 40, clientY: 10 }));
    fireEvent(canvas, new MouseEvent('pointerup', { bubbles: true, clientX: 40, clientY: 10 }));
    expect(placeSpy).not.toHaveBeenCalled();

    // Clean tap at (10, 10) maps to grid (0, 0) on 300x300 canvas for 30x30 grid
    fireEvent(canvas, new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
    fireEvent(canvas, new MouseEvent('pointerup', { bubbles: true, clientX: 10, clientY: 10 }));
    await waitFor(() => {
      expect(placeSpy).toHaveBeenCalledWith([{ x: 0, y: 0, sparkle: false }], bigPattern.id);
    });

    // Zoom to 200% (two clicks on +) and tap center (150, 150) -> maps to center cell (15, 15)
    fireEvent.click(screen.getByRole('button', { name: '放大画板' }));
    fireEvent.click(screen.getByRole('button', { name: '放大画板' }));
    expect(screen.getByRole('button', { name: '重置画板缩放' })).toHaveTextContent('200%');
    fireEvent(canvas, new MouseEvent('pointerdown', { bubbles: true, clientX: 150, clientY: 150 }));
    fireEvent(canvas, new MouseEvent('pointerup', { bubbles: true, clientX: 150, clientY: 150 }));
    await waitFor(() => {
      expect(placeSpy).toHaveBeenLastCalledWith([{ x: 15, y: 15, sparkle: false }], bigPattern.id);
    });

    // Right-click (button: 2) must not place a bead
    const callsBeforeRightClick = placeSpy.mock.calls.length;
    fireEvent(canvas, new MouseEvent('pointerdown', { bubbles: true, button: 2, clientX: 150, clientY: 150 }));
    fireEvent(canvas, new MouseEvent('pointerup', { bubbles: true, button: 2, clientX: 150, clientY: 150 }));
    expect(placeSpy).toHaveBeenCalledTimes(callsBeforeRightClick);
  });

  it('switches cleanly between small DOM pattern and large 30x30 Canvas pattern without React Hooks errors and renders customColor in GalleryView', async () => {
    const smallPattern: PerlerPatternDTO = {
      ...PATTERN_HEART,
      tier: 1,
      tierLabel: 'Lv.1 萌趣入门',
      unlockPoints: 0,
      unlocked: true,
    };
    const bigPattern: PerlerPatternDTO = {
      id: 't3-switch-big',
      title: '切换大图',
      tier: 3,
      tierLabel: 'Lv.3 创意达人',
      unlockPoints: 100,
      unlocked: true,
      width: 30,
      height: 30,
      palette: { P: { hex: '#F4B6C2', label: '樱粉' } },
      rows: Array.from({ length: 30 }, () => 'P'.repeat(30)),
      totalCells: 900,
    };
    const completedWithCustomColor: CanvasProgressDTO = {
      patternId: PATTERN_LEAF.id,
      placedCells: [
        { x: 1, y: 0, sparkle: true, customColor: '#FF85B3' },
        { x: 0, y: 1, sparkle: false },
        { x: 1, y: 1, sparkle: true },
      ],
      completedAt: '2026-12-31T19:30:00+08:00',
      isActive: false,
      updatedAt: '2026-12-31T19:30:00+08:00',
    };
    const leafWithTier: PerlerPatternDTO = {
      ...PATTERN_LEAF,
      tier: 1,
      tierLabel: 'Lv.1 萌趣入门',
      unlockPoints: 0,
      unlocked: true,
    };
    const stateSmall = makeCanvasState({
      patterns: [smallPattern, bigPattern, leafWithTier],
      tiers: [
        { tier: 1, label: 'Lv.1 萌趣入门', unlockPoints: 0, unlocked: true, totalCount: 2, completedCount: 1, remainingPoints: 0 },
        { tier: 3, label: 'Lv.3 创意达人', unlockPoints: 100, unlocked: true, totalCount: 1, completedCount: 0, remainingPoints: 0 },
      ],
      activePatternId: smallPattern.id,
      activeProgress: {
        patternId: smallPattern.id,
        placedCells: [],
        completedAt: null,
        isActive: true,
        updatedAt: '2026-12-31T10:00:00+08:00',
      },
      progressList: [
        {
          patternId: smallPattern.id,
          placedCells: [],
          completedAt: null,
          isActive: true,
          updatedAt: '2026-12-31T10:00:00+08:00',
        },
        completedWithCustomColor,
      ],
      gallery: [completedWithCustomColor],
    });
    const stateBig: CanvasStateResponse = {
      ...stateSmall,
      activePatternId: bigPattern.id,
      activeProgress: {
        patternId: bigPattern.id,
        placedCells: [{ x: 0, y: 0, sparkle: true, customColor: '#FF85B3' }],
        completedAt: null,
        isActive: true,
        updatedAt: '2026-12-31T10:05:00+08:00',
      },
    };
    vi.spyOn(api, 'getBeadState').mockResolvedValue(stateSmall);
    const selectSpy = vi
      .spyOn(api, 'selectPattern')
      .mockResolvedValueOnce(stateBig)
      .mockResolvedValueOnce(stateSmall);
    const placeSpy = vi.spyOn(api, 'placeBeads');

    renderBeadsRoute();
    await screen.findByRole('heading', { name: '小爱心', level: 2 });
    expect(screen.getByTestId('peg-0-0')).toBeInTheDocument();

    // Switch to Lv.3 tab and select 30x30 big pattern -> must NOT crash with Rules of Hooks error
    fireEvent.click(screen.getByRole('button', { name: /Lv\.3/ }));
    fireEvent.click(screen.getByRole('button', { name: /选择图纸 切换大图/ }));
    const canvas = await screen.findByTestId('pixel-board-canvas');
    expect(selectSpy).toHaveBeenCalledWith(bigPattern.id);

    // Tapping already-placed cell (0, 0) on big canvas is a no-op
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 300,
      height: 300,
      right: 300,
      bottom: 300,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    fireEvent(canvas, new MouseEvent('pointerdown', { bubbles: true, clientX: 10, clientY: 10 }));
    fireEvent(canvas, new MouseEvent('pointerup', { bubbles: true, clientX: 10, clientY: 10 }));
    expect(placeSpy).not.toHaveBeenCalled();

    // Switch back to Lv.1 small pattern -> must NOT crash either
    fireEvent.click(screen.getByRole('button', { name: /Lv\.1/ }));
    fireEvent.click(screen.getByRole('button', { name: /选择图纸 小爱心/ }));
    expect(await screen.findByTestId('peg-0-0')).toBeInTheDocument();

    // GalleryView renders tier badge and custom sparkle color #FF85B3
    fireEvent.click(screen.getByRole('tab', { name: /我的作品墙/ }));
    expect(await screen.findByText('Lv.1 萌趣入门 · 2×2')).toBeInTheDocument();
    const galleryEl = screen.getByRole('region', { name: '我的作品墙' });
    expect(galleryEl.querySelector('circle[fill="#FF85B3"]')).toBeTruthy();
  });

  it('lets child create a new wish with title/note and shows it in 待审核 list, while displaying returned parentNote gently', async () => {
    const returnedWish = makeWish({
      id: 'wish-ret',
      title: '新款盲盒全套',
      status: 'returned',
      costPoints: null,
      parentNote: '全套有点贵哦，要不要先挑一个最喜欢的款式？',
    });

    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [makeWish(), returnedWish],
      pinnedWish: null,
      wishPoints: 20,
    } satisfies ListWishesResponse);

    const createdWish = makeWish({
      id: 'wish-new',
      title: '草莓味润唇膏',
      note: '粉色外壳那一款',
      imageUrl: '/uploads/lipbalm.jpg',
      status: 'pending_review',
      costPoints: null,
      reviewedAt: null,
    });
    const uploadSpy = vi.spyOn(api, 'uploadImage').mockResolvedValue({
      imageUrl: '/uploads/lipbalm.jpg',
    });
    const createSpy = vi.spyOn(api, 'createWish').mockResolvedValue(createdWish);

    renderWishesRoute();
    expect(await screen.findByText('奶油风贴纸套装')).toBeInTheDocument();

    // Open CreateWishModal
    fireEvent.click(screen.getByRole('button', { name: /\+\s*许个新心愿/ }));
    const dialog = screen.getByRole('dialog', { name: '许个新心愿' });

    // Upload optional image
    const fileInput = within(dialog).getByLabelText(/参考图片/);
    const file = new File(['img-bytes'], 'lipbalm.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [file] } });
    await waitFor(() => {
      expect(mockCompressImage).toHaveBeenCalledWith(file);
      expect(uploadSpy).toHaveBeenCalled();
    });

    // Fill title and note
    fireEvent.change(within(dialog).getByLabelText(/心愿名称/), {
      target: { value: '草莓味润唇膏' },
    });
    fireEvent.change(within(dialog).getByLabelText(/补充说明/), {
      target: { value: '粉色外壳那一款' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: '提交心愿' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        title: '草莓味润唇膏',
        note: '粉色外壳那一款',
        imageUrl: '/uploads/lipbalm.jpg',
      });
    });

    // Automatically switches to 待审核与退回 tab and displays the newly created wish + returned wish
    expect(await screen.findByText('草莓味润唇膏')).toBeInTheDocument();
    expect(screen.getByText('粉色外壳那一款')).toBeInTheDocument();
    expect(screen.getByText('待审核')).toBeInTheDocument();

    const returnedNote = screen.getByText('全套有点贵哦，要不要先挑一个最喜欢的款式？');
    expect(returnedNote).toBeInTheDocument();
    // Ensure gentle warm amber styling rather than harsh red styling
    const returnedCard = returnedNote.closest('article');
    expect(returnedCard?.className).not.toMatch(/red-/);
  });

  it('lets child pin an approved wish and request redemption once wishPoints >= costPoints', async () => {
    const wishAffordable = makeWish({
      id: 'wish-ok',
      title: '淡紫色荧光笔',
      costPoints: 30,
      isPinned: false,
    });
    const wishExpensive = makeWish({
      id: 'wish-far',
      title: '积木小屋',
      costPoints: 80,
      isPinned: false,
    });

    const getWishesSpy = vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [wishAffordable, wishExpensive],
      pinnedWish: null,
      wishPoints: 45,
    });

    const pinSpy = vi.spyOn(api, 'pinWish').mockResolvedValue({
      ...wishAffordable,
      isPinned: true,
    });

    const redeemSpy = vi.spyOn(api, 'redeemWish').mockResolvedValue({
      wish: {
        ...wishAffordable,
        status: 'redeem_requested',
        isPinned: false,
        redeemedAt: '2026-12-25T18:10:00+08:00',
      },
      wallet: {
        totalBaseBeadsEarned: 10,
        totalRareBeadsEarned: 4,
        placedBaseBeads: 0,
        placedRareBeads: 0,
        availableBaseBeads: 10,
        availableRareBeads: 4,
        totalWishPointsEarned: 45,
        spentWishPoints: 30,
        rolledBackWishPoints: 0,
        wishPointsBalance: 15,
      },
    });

    renderWishesRoute();

    const okCard = (await screen.findByText('淡紫色荧光笔')).closest('article')!;
    const farCard = screen.getByText('积木小屋').closest('article')!;

    // Expensive wish cannot be redeemed yet
    expect(within(farCard).getByRole('button', { name: '一键申请兑现' })).toBeDisabled();

    // Pin affordable wish
    fireEvent.click(within(okCard).getByRole('button', { name: '置顶到首页' }));
    await waitFor(() => {
      expect(pinSpy).toHaveBeenCalledWith('wish-ok');
    });
    expect(await within(okCard).findByText('已置顶')).toBeInTheDocument();

    // Request redemption with confirmation step
    fireEvent.click(within(okCard).getByRole('button', { name: '一键申请兑现' }));
    const confirmDialog = screen.getByRole('dialog', { name: '确认申请兑现' });
    expect(within(confirmDialog).getByText(/30/)).toBeInTheDocument();
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认申请' }));

    await waitFor(() => {
      expect(redeemSpy).toHaveBeenCalledWith('wish-ok');
    });

    expect(await screen.findByTestId('wish-points-balance')).toHaveTextContent('15');
    expect(within(okCard).getByText('等待家长兑现')).toBeInTheDocument();

    // Verify realtime refreshTick triggers reload
    const callsBefore = getWishesSpy.mock.calls.length;
    act(() => {
      emitWsEvent({
        type: 'wish_updated',
        timestamp: '2026-12-25T18:15:00+08:00',
        wishId: 'wish-ok',
      });
    });
    await waitFor(() => {
      expect(getWishesSpy.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });

  it('keeps active blob preview URL alive across parent re-renders and revokes it on unmount', async () => {
    const origCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const origRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    const createObjectURL = vi.fn(() => 'blob:mock-preview-1');
    const revokeObjectURL = vi.fn();

    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      writable: true,
      value: createObjectURL,
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      writable: true,
      value: revokeObjectURL,
    });

    try {
      const getWishesSpy = vi.spyOn(api, 'getWishes').mockResolvedValue({
        wishes: [makeWish()],
        pinnedWish: null,
        wishPoints: 20,
      });
      vi.spyOn(api, 'uploadImage').mockResolvedValue({
        imageUrl: '/uploads/wish-preview.jpg',
      });

      renderWishesRoute();
      await screen.findByText('奶油风贴纸套装');

      fireEvent.click(screen.getByRole('button', { name: /\+\s*许个新心愿/ }));
      const dialog = screen.getByRole('dialog', { name: '许个新心愿' });

      const fileInput = within(dialog).getByLabelText(/参考图片/);
      const file = new File(['img-bytes'], 'wish.png', { type: 'image/png' });
      fireEvent.change(fileInput, { target: { files: [file] } });

      const previewImg = await within(dialog).findByAltText('心愿参考图片预览');
      expect(previewImg).toHaveAttribute('src', 'blob:mock-preview-1');
      expect(createObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).not.toHaveBeenCalled();

      // Trigger parent re-render via WS refreshTick (creates new inline onClose prop)
      const callsBefore = getWishesSpy.mock.calls.length;
      act(() => {
        emitWsEvent({
          type: 'wish_updated',
          timestamp: '2026-12-25T18:20:00+08:00',
          wishId: 'wish-1',
        });
      });
      await waitFor(() => {
        expect(getWishesSpy.mock.calls.length).toBeGreaterThan(callsBefore);
      });

      // Preview URL must still be alive while modal stays open
      expect(revokeObjectURL).not.toHaveBeenCalled();
      expect(within(dialog).getByAltText('心愿参考图片预览')).toHaveAttribute(
        'src',
        'blob:mock-preview-1',
      );

      // Unmount modal via Escape -> revokes blob URL exactly once
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => {
        expect(screen.queryByRole('dialog', { name: '许个新心愿' })).not.toBeInTheDocument();
      });
      expect(revokeObjectURL).toHaveBeenCalledTimes(1);
      expect(revokeObjectURL).toHaveBeenCalledWith('blob:mock-preview-1');
    } finally {
      if (origCreate) {
        Object.defineProperty(URL, 'createObjectURL', origCreate);
      } else {
        delete (URL as { createObjectURL?: unknown }).createObjectURL;
      }
      if (origRevoke) {
        Object.defineProperty(URL, 'revokeObjectURL', origRevoke);
      } else {
        delete (URL as { revokeObjectURL?: unknown }).revokeObjectURL;
      }
    }
  });

  it('displays parent review comments on wish cards and lets child reply via api.addChildWishComment', async () => {
    const wishWithComment = makeWish({
      id: 'wish-chat',
      title: '淡紫色拼豆礼盒',
      status: 'approved',
      costPoints: 40,
      parentNote: '寒假完成目标就安排！',
      comments: [
        {
          id: 'wc-1',
          targetType: 'wish',
          targetId: 'wish-chat',
          authorRole: 'parent',
          kind: 'wish_review',
          content: '寒假完成目标就安排！',
          createdAt: '2026-12-25T11:00:00+08:00',
        },
      ],
    });

    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [wishWithComment],
      pinnedWish: wishWithComment,
      wishPoints: 20,
    } satisfies ListWishesResponse);

    const wishReplySpy = vi.spyOn(api, 'addChildWishComment').mockResolvedValue({
      id: 'wc-2',
      targetType: 'wish',
      targetId: 'wish-chat',
      authorRole: 'child',
      kind: 'reply',
      content: '好耶，我会加油攒积分！',
      createdAt: '2026-12-25T11:05:00+08:00',
    });

    renderWishesRoute();
    const card = await screen.findByTestId('wish-card-wish-chat');
    fireEvent.click(within(card).getByRole('button', { name: '回复' }));
    fireEvent.click(within(card).getByRole('button', { name: '好耶，我会加油攒积分！' }));

    await waitFor(() => {
      expect(wishReplySpy).toHaveBeenCalledWith('wish-chat', '好耶，我会加油攒积分！');
    });
    expect(
      await within(card).findByText('好耶，我会加油攒积分！', { selector: 'p' }),
    ).toBeInTheDocument();
  });

  it('preserves existing wish comments when redeemWish response omits comments', async () => {
    const wishWithComments = makeWish({
      id: 'wish-redeem-keep',
      title: '奶油风手账胶带',
      status: 'approved',
      costPoints: 20,
      comments: [
        {
          id: 'c-keep-1',
          targetType: 'wish',
          targetId: 'wish-redeem-keep',
          authorRole: 'parent',
          kind: 'wish_review',
          content: '攒够 20 分就立刻安排！',
          createdAt: '2026-12-25T10:30:00+08:00',
        },
      ],
    });

    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [wishWithComments],
      pinnedWish: wishWithComments,
      wishPoints: 25,
    } satisfies ListWishesResponse);

    const { comments: _omitted, ...wishWithoutComments } = wishWithComments;
    vi.spyOn(api, 'redeemWish').mockResolvedValue({
      wish: {
        ...wishWithoutComments,
        status: 'redeem_requested',
        isPinned: false,
        redeemedAt: '2026-12-25T18:00:00+08:00',
      },
      wallet: {
        totalBaseBeadsEarned: 10,
        totalRareBeadsEarned: 2,
        placedBaseBeads: 0,
        placedRareBeads: 0,
        availableBaseBeads: 10,
        availableRareBeads: 2,
        totalWishPointsEarned: 25,
        spentWishPoints: 20,
        rolledBackWishPoints: 0,
        wishPointsBalance: 5,
      },
    });

    renderWishesRoute();
    const card = await screen.findByTestId('wish-card-wish-redeem-keep');
    expect(within(card).getByText('攒够 20 分就立刻安排！')).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: '一键申请兑现' }));
    const confirmDialog = screen.getByRole('dialog', { name: '确认申请兑现' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认申请' }));

    // Verify wish transitions to 等待家长兑现 AND preserves existing comments
    expect(await within(card).findByText('等待家长兑现')).toBeInTheDocument();
    expect(within(card).getByText('攒够 20 分就立刻安排！')).toBeInTheDocument();
  });
});
