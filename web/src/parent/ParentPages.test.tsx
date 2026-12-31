import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type {
  BeadWalletDTO,
  LiveStatusDTO,
  RealtimeEvent,
  TaskInstanceDTO,
  TaskTemplateDTO,
  WishDTO,
} from '@doudou/shared';
import { api, ApiError, PARENT_TOKEN_STORAGE_KEY } from '../lib/api';
import { LiveDashboardPage } from './LiveDashboardPage';
import { ParentAuthGate } from './ParentAuthGate';
import { ParentLayout } from './ParentLayout';
import { ParentWishPage } from './ParentWishPage';
import { ReviewQueuePage } from './ReviewQueuePage';
import { TaskManagePage } from './TaskManagePage';

const wsAnyHandlers = new Set<(event: RealtimeEvent) => void>();
const mockWsClose = vi.fn();
const mockCreateWsClient = vi.fn(() => ({
  on: () => () => {},
  onAny: (handler: (event: RealtimeEvent) => void) => {
    wsAnyHandlers.add(handler);
    return () => wsAnyHandlers.delete(handler);
  },
  onStateChange: () => () => {},
  getState: () => 'open' as const,
  close: mockWsClose,
}));

vi.mock('../lib/wsClient', () => ({
  createWsClient: (...args: unknown[]) => (mockCreateWsClient as (...a: unknown[]) => unknown)(...args),
}));

vi.mock('../lib/imageCompress', () => ({
  compressImage: vi.fn(async (file: File) => new Blob([file], { type: 'image/jpeg' })),
}));

function emitWsEvent(event: RealtimeEvent) {
  wsAnyHandlers.forEach((fn) => fn(event));
}

function makeWallet(overrides: Partial<BeadWalletDTO> = {}): BeadWalletDTO {
  return {
    totalBaseBeadsEarned: 10,
    totalRareBeadsEarned: 3,
    placedBaseBeads: 0,
    placedRareBeads: 0,
    availableBaseBeads: 10,
    availableRareBeads: 3,
    totalWishPointsEarned: 20,
    spentWishPoints: 0,
    rolledBackWishPoints: 0,
    wishPointsBalance: 20,
    ...overrides,
  };
}

function makeTask(overrides: Partial<TaskInstanceDTO> = {}): TaskInstanceDTO {
  return {
    id: 'task-1',
    templateId: 'tpl-1',
    scheduledDate: '2026-12-25',
    title: '数学同步练习册',
    verificationType: 'quality_review',
    focusMode: 'desktop_companion',
    timingSemantic: 'deliverable',
    estimatedMinutes: 30,
    baseBeads: 4,
    graceMinutes: 10,
    plannedStartAt: '2026-12-25T16:30:00+08:00',
    latestDeadlineAt: '2026-12-25T20:00:00+08:00',
    sortOrder: 0,
    status: 'pending',
    onTimeBonusEligible: true,
    onTimeRareBeads: 2,
    unbrokenFocus: true,
    bufferUsed: false,
    bufferExpiresAt: null,
    submittedImageUrl: null,
    submittedImageUrls: [],
    submittedNote: null,
    submittedAt: null,
    approvedAt: null,
    reworkReason: null,
    precreditedBaseBeads: 0,
    precreditedRareBeads: 0,
    precreditedWishPoints: 0,
    rolledBackWishPoints: 0,
    createdAt: '2026-12-25T00:00:00+08:00',
    updatedAt: '2026-12-25T00:00:00+08:00',
    ...overrides,
  };
}

function makeTemplate(overrides: Partial<TaskTemplateDTO> = {}): TaskTemplateDTO {
  return {
    id: 'tpl-1',
    title: '英语听力 15 分钟',
    verificationType: 'habit_checkin',
    focusMode: 'offscreen_timer',
    timingSemantic: 'duration_target',
    estimatedMinutes: 15,
    baseBeads: 3,
    graceMinutes: 10,
    suggestedStartHhmm: '18:00',
    latestDeadlineHhmm: '20:30',
    isDailyRepeat: true,
    active: true,
    sortOrder: 0,
    createdAt: '2026-12-20T00:00:00+08:00',
    ...overrides,
  };
}

function makeWish(overrides: Partial<WishDTO> = {}): WishDTO {
  return {
    id: 'wish-1',
    title: '奶油风贴纸套装',
    note: '想要淡紫色小熊系列',
    imageUrl: null,
    status: 'pending_review',
    costPoints: null,
    parentNote: null,
    isPinned: false,
    createdAt: '2026-12-25T10:00:00+08:00',
    reviewedAt: null,
    redeemedAt: null,
    fulfilledAt: null,
    ...overrides,
  };
}

function makeLiveStatus(overrides: Partial<LiveStatusDTO> = {}): LiveStatusDTO {
  return {
    updatedAt: '2026-12-25T16:40:00+08:00',
    state: 'idle',
    activeTask: null,
    elapsedSeconds: 0,
    pendingReviewCount: 0,
    reworkCount: 0,
    completedTodayCount: 1,
    totalTodayCount: 3,
    pendingWishCount: 0,
    redeemRequestCount: 0,
    ...overrides,
  };
}

function renderParentApp(initialEntry = '/parent') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/parent" element={<ParentAuthGate />}>
          <Route element={<ParentLayout />}>
            <Route index element={<LiveDashboardPage />} />
            <Route path="review" element={<ReviewQueuePage />} />
            <Route path="tasks" element={<TaskManagePage />} />
            <Route path="wishes" element={<ParentWishPage />} />
          </Route>
        </Route>
        <Route path="/child" element={<div data-testid="child-home">孩子端</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('Parent UI workflows', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-25T16:40:00+08:00'));
    window.localStorage.clear();
    delete window.AndroidParentBridge;
    wsAnyHandlers.clear();
    mockWsClose.mockClear();
    mockCreateWsClient.mockClear();

    vi.spyOn(api, 'getLiveStatus').mockResolvedValue(makeLiveStatus());
    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getPendingReviewTasks').mockResolvedValue({ tasks: [] });
    vi.spyOn(api, 'listTemplates').mockResolvedValue([]);
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: null,
      wishPoints: 20,
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    window.localStorage.clear();
    delete window.AndroidParentBridge;
  });

  it('blocks parent routes behind PIN gate, persists token, notifies AndroidParentBridge on login and logout', async () => {
    const onAuthToken = vi.fn();
    const onLogout = vi.fn();
    window.AndroidParentBridge = { onAuthToken, onLogout };

    const loginSpy = vi
      .spyOn(api, 'parentLogin')
      .mockRejectedValueOnce(new Error('家长口令不正确'))
      .mockResolvedValueOnce({ token: 'tok-fresh-123', deviceLabel: '家长小米手机' });

    renderParentApp('/parent');

    // Should render PIN gate and not connect parent WebSocket yet
    const pinInput = await screen.findByLabelText('家长口令');
    expect(mockCreateWsClient).not.toHaveBeenCalled();

    // Wrong PIN shows friendly error
    fireEvent.change(pinInput, { target: { value: '0000' } });
    fireEvent.click(screen.getByRole('button', { name: '解锁家长端' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('家长口令不正确');
    expect(onAuthToken).not.toHaveBeenCalled();

    // Valid PIN persists token, calls AndroidParentBridge.onAuthToken, connects WS
    fireEvent.change(pinInput, { target: { value: '2026' } });
    fireEvent.click(screen.getByRole('button', { name: '解锁家长端' }));

    await waitFor(() => {
      expect(loginSpy).toHaveBeenLastCalledWith('2026', '家长小米手机');
    });
    expect(window.localStorage.getItem(PARENT_TOKEN_STORAGE_KEY)).toBe('tok-fresh-123');
    expect(onAuthToken).toHaveBeenCalledWith('tok-fresh-123');
    expect(await screen.findByText('当前空闲')).toBeInTheDocument();
    expect(mockCreateWsClient).toHaveBeenCalledWith('parent', 'tok-fresh-123');

    // Logout clears stored token and notifies AndroidParentBridge.onLogout
    fireEvent.click(screen.getByRole('button', { name: '退出' }));
    expect(window.localStorage.getItem(PARENT_TOKEN_STORAGE_KEY)).toBeNull();
    expect(onLogout).toHaveBeenCalledTimes(1);
    expect(await screen.findByLabelText('家长口令')).toBeInTheDocument();
  });

  it('validates persisted token on mount and notifies AndroidParentBridge.onAuthToken automatically', async () => {
    const onAuthToken = vi.fn();
    window.AndroidParentBridge = { onAuthToken };
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-saved-456');

    const checkSpy = vi
      .spyOn(api, 'checkParentAuth')
      .mockResolvedValue({ ok: true, deviceLabel: '爸爸小米手机' });

    renderParentApp('/parent');

    await waitFor(() => {
      expect(checkSpy).toHaveBeenCalledTimes(1);
    });
    expect(onAuthToken).toHaveBeenCalledWith('tok-saved-456');
    expect(await screen.findByText('当前空闲')).toBeInTheDocument();
    expect(mockCreateWsClient).toHaveBeenCalledWith('parent', 'tok-saved-456');
  });

  it('LiveDashboardPage displays live focusing/buffer status, sends 1-tap praise with stable praiseId, nudges, and reschedules', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const focusTask = makeTask({
      id: 't-focus',
      title: '数学同步练习册',
      status: 'focusing',
      plannedStartAt: '2026-12-25T16:30:00+08:00',
      latestDeadlineAt: '2026-12-25T20:00:00+08:00',
    });
    const pendingTask = makeTask({
      id: 't-pending',
      title: '跳绳 10 分钟',
      status: 'pending',
      plannedStartAt: '2026-12-25T17:30:00+08:00',
      latestDeadlineAt: '2026-12-25T21:00:00+08:00',
      sortOrder: 1,
    });
    const reworkTask = makeTask({
      id: 't-rework',
      scheduledDate: '2026-12-24',
      title: '语文生字订正',
      status: 'rework_required',
      reworkReason: '第 2 行再拍清晰点',
    });

    vi.spyOn(api, 'getLiveStatus').mockResolvedValue(
      makeLiveStatus({
        state: 'focusing',
        activeTask: focusTask,
        elapsedSeconds: 480, // 8 minutes
        pendingReviewCount: 2,
        reworkCount: 1,
        completedTodayCount: 1,
        totalTodayCount: 3,
        pendingWishCount: 1,
        redeemRequestCount: 1,
      }),
    );
    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [focusTask, pendingTask],
      reworkTasks: [reworkTask],
    });

    const praiseSpy = vi.spyOn(api, 'praiseTask').mockResolvedValue({
      task: focusTask,
      praiseGranted: true,
      message: '专注力在线👍',
      wallet: makeWallet({ availableRareBeads: 4 }),
    });
    const nudgeSpy = vi.spyOn(api, 'nudgeTask').mockResolvedValue({
      task: pendingTask,
      message: '到点啦，准备收尾开动吧~',
    });
    const rescheduleSpy = vi.spyOn(api, 'parentRescheduleTask').mockResolvedValue({
      ...pendingTask,
      plannedStartAt: '2026-12-25T18:30:00+08:00',
      latestDeadlineAt: '2026-12-25T21:30:00+08:00',
      onTimeBonusEligible: true,
    });

    renderParentApp('/parent');

    // Live status headline & summary counts
    expect(await screen.findByText(/正在专注：数学同步练习册/)).toBeInTheDocument();
    expect(screen.getByText(/已进行 8 分钟/)).toBeInTheDocument();
    expect(screen.getByText(/今日已完成 1 \/ 3 项/)).toBeInTheDocument();
    expect(screen.getByText(/待补充作业 1 项/)).toBeInTheDocument();

    // Navigation badge counts: 待验收 (2), 心愿审批 (1+1=2)
    const nav = screen.getByRole('navigation', { name: '家长端导航' });
    expect(within(nav).getByRole('link', { name: /待验收.*2/ })).toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: /心愿审批.*2/ })).toBeInTheDocument();

    // 1-tap preset praise chip sends stable praiseId
    fireEvent.click(screen.getByRole('button', { name: '专注力在线👍' }));
    await waitFor(() => {
      expect(praiseSpy).toHaveBeenCalledTimes(1);
    });
    const [praiseToken, praisedId, praisePayload] = praiseSpy.mock.calls[0];
    expect(praiseToken).toBe('tok-parent');
    expect(praisedId).toBe('t-focus');
    expect(praisePayload).toBeDefined();
    expect(praisePayload?.message).toBe('专注力在线👍');
    expect(typeof praisePayload?.praiseId).toBe('string');
    expect((praisePayload?.praiseId ?? '').length).toBeGreaterThan(4);

    // Gentle nudge on pending task
    const pendingCard = screen.getByTestId('parent-task-t-pending');
    fireEvent.click(within(pendingCard).getByRole('button', { name: '轻戳提醒' }));
    fireEvent.click(await screen.findByRole('button', { name: '到点啦，准备收尾开动吧~' }));
    await waitFor(() => {
      expect(nudgeSpy).toHaveBeenCalledWith('tok-parent', 't-pending', '到点啦，准备收尾开动吧~');
    });

    // Parent reschedule preserving on-time bonus
    fireEvent.click(within(pendingCard).getByRole('button', { name: '顺延/改时间' }));
    const dialog = screen.getByRole('dialog', { name: /顺延 \/ 调整时间/ });
    fireEvent.change(within(dialog).getByLabelText('新的计划开始时间'), {
      target: { value: '18:30' },
    });
    fireEvent.change(within(dialog).getByLabelText('新的最晚截止时间'), {
      target: { value: '21:30' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '确认调整' }));
    await waitFor(() => {
      expect(rescheduleSpy).toHaveBeenCalledWith('tok-parent', 't-pending', {
        plannedStartAt: '2026-12-25T18:30:00+08:00',
        latestDeadlineAt: '2026-12-25T21:30:00+08:00',
        resetBonusEligible: true,
      });
    });

    // WS state_snapshot switches live status card to 3-min buffer
    act(() => {
      emitWsEvent({
        type: 'state_snapshot',
        timestamp: '2026-12-25T16:41:00+08:00',
        payload: makeLiveStatus({
          state: 'buffer_active',
          activeTask: {
            ...pendingTask,
            status: 'buffer_active',
            bufferExpiresAt: '2026-12-25T16:44:00+08:00',
          },
          elapsedSeconds: 0,
        }) as unknown as Record<string, unknown>,
      });
    });
    expect(await screen.findByText(/已启用 3 分钟收尾缓冲/)).toBeInTheDocument();
  });

  it('ReviewQueuePage lets parent zoom photo, approve with bonus praise bead, approve only, or reject to rework with required reason', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const hwTask = makeTask({
      id: 't-hw',
      title: '数学应用题练习',
      verificationType: 'quality_review',
      status: 'submitted_precredited',
      submittedImageUrl: '/uploads/hw-1.jpg',
      submittedNote: '第 1 到 3 页都写完啦',
      submittedAt: '2026-12-25T16:30:00+08:00',
      precreditedBaseBeads: 4,
      precreditedRareBeads: 2,
      precreditedWishPoints: 6,
    });
    const screenTask = makeTask({
      id: 't-screen',
      title: '晚间屏幕时长截图',
      verificationType: 'screen_time_screenshot',
      status: 'submitted_precredited',
      submittedImageUrl: '/uploads/screen-1.jpg',
      submittedAt: '2026-12-25T20:10:00+08:00',
    });
    const habitDone = makeTask({
      id: 't-habit-done',
      title: '每日阅读 20 分钟',
      verificationType: 'habit_checkin',
      status: 'completed',
      submittedNote: '读了《小王子》第三章',
      submittedImageUrl: '/uploads/book-1.jpg',
      approvedAt: '2026-12-25T15:50:00+08:00',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [hwTask, screenTask, habitDone],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getPendingReviewTasks').mockResolvedValue({
      tasks: [hwTask, screenTask],
    });

    const approveSpy = vi.spyOn(api, 'approveTask').mockResolvedValue({
      task: { ...hwTask, status: 'completed' },
      restoredWishPoints: 0,
      praiseGranted: true,
      wallet: makeWallet(),
    });
    const reworkSpy = vi.spyOn(api, 'reworkTask').mockResolvedValue({
      task: { ...screenTask, status: 'rework_required', reworkReason: '请截取包含今日总时长的完整页面' },
      rolledBackWishPoints: 4,
      wallet: makeWallet(),
    });

    renderParentApp('/parent/review');

    const hwCard = await screen.findByTestId('review-card-t-hw');
    expect(within(hwCard).getByText('数学应用题练习')).toBeInTheDocument();

    // Tap photo thumbnail -> opens full-screen lightbox
    fireEvent.click(within(hwCard).getByRole('button', { name: /放大查看.*数学应用题练习/ }));
    const lightbox = screen.getByRole('dialog', { name: '照片放大查看' });
    expect(within(lightbox).getByRole('img')).toHaveAttribute('src', '/uploads/hw-1.jpg');
    fireEvent.click(within(lightbox).getByRole('button', { name: '关闭预览' }));
    expect(screen.queryByRole('dialog', { name: '照片放大查看' })).not.toBeInTheDocument();

    // Reject to rework requires non-empty reason
    const screenCard = screen.getByTestId('review-card-t-screen');
    fireEvent.click(within(screenCard).getByRole('button', { name: '退回重做' }));
    fireEvent.click(within(screenCard).getByRole('button', { name: '确认退回' }));
    expect(within(screenCard).getByRole('alert')).toHaveTextContent(/退回原因/);
    expect(reworkSpy).not.toHaveBeenCalled();

    fireEvent.change(within(screenCard).getByLabelText('退回原因'), {
      target: { value: '请截取包含今日总时长的完整页面' },
    });
    fireEvent.click(within(screenCard).getByRole('button', { name: '确认退回' }));
    await waitFor(() => {
      expect(reworkSpy).toHaveBeenCalledWith(
        'tok-parent',
        't-screen',
        '请截取包含今日总时长的完整页面',
      );
    });

    // Approve homework with bonus praise bead
    fireEvent.click(within(hwCard).getByRole('button', { name: '验收通过并点赞 (+1 闪光豆)' }));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith(
        'tok-parent',
        't-hw',
        expect.objectContaining({ praise: true }),
      );
    });

    // Collapsible completed habit records section
    fireEvent.click(screen.getByRole('button', { name: /今日已验收 \/ 习惯打卡记录/ }));
    expect(await screen.findByText('每日阅读 20 分钟')).toBeInTheDocument();
    expect(screen.getByText('读了《小王子》第三章')).toBeInTheDocument();
  });

  it('TaskManagePage supports creating ad-hoc tasks, daily templates, toggling active, and deleting templates', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const existingTpl = makeTemplate();
    vi.spyOn(api, 'listTemplates').mockResolvedValue([existingTpl]);

    const createAdhocSpy = vi.spyOn(api, 'createAdhocTask').mockResolvedValue(
      makeTask({ id: 'adhoc-1', title: '整理书包' }),
    );
    const createTemplateSpy = vi.spyOn(api, 'createTemplate').mockResolvedValue(
      makeTemplate({ id: 'tpl-2', title: '晚间练字 20 分钟' }),
    );
    const toggleSpy = vi.spyOn(api, 'toggleTemplate').mockResolvedValue({
      ...existingTpl,
      active: false,
    });
    const deleteSpy = vi.spyOn(api, 'deleteTemplate').mockResolvedValue({
      deleted: true,
      id: 'tpl-1',
    });

    renderParentApp('/parent/tasks');

    expect(await screen.findByText('英语听力 15 分钟')).toBeInTheDocument();

    // Open create modal -> create ad-hoc task
    fireEvent.click(screen.getByRole('button', { name: /\+ 派发任务/ }));
    const dialog = screen.getByRole('dialog', { name: '派发任务' });
    fireEvent.change(within(dialog).getByLabelText('任务标题'), { target: { value: '整理书包' } });
    fireEvent.change(within(dialog).getByLabelText('验收方式'), {
      target: { value: 'habit_checkin' },
    });
    fireEvent.change(within(dialog).getByLabelText('预计时长（分钟）'), {
      target: { value: '10' },
    });
    fireEvent.change(within(dialog).getByLabelText('基础豆数'), { target: { value: '2' } });
    fireEvent.change(within(dialog).getByLabelText('最晚截止时间'), { target: { value: '21:00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));

    await waitFor(() => {
      expect(createAdhocSpy).toHaveBeenCalledWith(
        'tok-parent',
        expect.objectContaining({
          title: '整理书包',
          verificationType: 'habit_checkin',
          focusMode: 'offscreen_timer',
          timingSemantic: 'duration_target',
          estimatedMinutes: 10,
          baseBeads: 2,
          latestDeadlineHhmm: '21:00',
        }),
      );
    });

    // Open create modal -> toggle to daily template -> create template
    fireEvent.click(screen.getByRole('button', { name: /\+ 派发任务/ }));
    const tplDialog = screen.getByRole('dialog', { name: '派发任务' });
    fireEvent.click(within(tplDialog).getByRole('button', { name: '每日重复模板' }));
    fireEvent.change(within(tplDialog).getByLabelText('任务标题'), {
      target: { value: '晚间练字 20 分钟' },
    });
    fireEvent.change(within(tplDialog).getByLabelText(/开始时间/), {
      target: { value: '19:00' },
    });
    fireEvent.change(within(tplDialog).getByLabelText('最晚截止时间'), {
      target: { value: '21:00' },
    });
    fireEvent.click(within(tplDialog).getByRole('button', { name: '保存每日模板' }));

    await waitFor(() => {
      expect(createTemplateSpy).toHaveBeenCalledWith(
        'tok-parent',
        expect.objectContaining({
          title: '晚间练字 20 分钟',
          verificationType: 'quality_review',
          focusMode: 'desktop_companion',
          timingSemantic: 'deliverable',
          suggestedStartHhmm: '19:00',
          latestDeadlineHhmm: '21:00',
          isDailyRepeat: true,
        }),
      );
    });

    // Toggle template off
    const tplCard = screen.getByTestId('template-card-tpl-1');
    fireEvent.click(within(tplCard).getByRole('switch'));
    await waitFor(() => {
      expect(toggleSpy).toHaveBeenCalledWith('tok-parent', 'tpl-1', false);
    });

    // Delete template with confirmation
    fireEvent.click(within(tplCard).getByRole('button', { name: '删除' }));
    const confirmDialog = screen.getByRole('dialog', { name: '确认删除模板' });
    fireEvent.click(within(confirmDialog).getByRole('button', { name: '确认删除' }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('tok-parent', 'tpl-1');
    });
  });

  it('ParentWishPage lets parent price & approve a child wish, return with required note, and mark a redeem request fulfilled', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const pendingWish = makeWish({
      id: 'w-pending',
      title: '淡紫色贴纸手账本',
      note: '期末考试后想要',
      imageUrl: '/uploads/wish-1.jpg',
      status: 'pending_review',
    });
    const returnWish = makeWish({
      id: 'w-return',
      title: '豪华积木大礼盒',
      status: 'pending_review',
    });
    const redeemWish = makeWish({
      id: 'w-redeem',
      title: '周末去猫咖玩 1 小时',
      status: 'redeem_requested',
      costPoints: 35,
      redeemedAt: '2026-12-25T12:00:00+08:00',
    });
    const fulfilledWish = makeWish({
      id: 'w-done',
      title: '草莓味奶茶',
      status: 'fulfilled',
      costPoints: 15,
      fulfilledAt: '2026-12-24T18:00:00+08:00',
    });

    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [pendingWish, returnWish, redeemWish, fulfilledWish],
      pinnedWish: null,
      wishPoints: 30,
    });

    const reviewSpy = vi
      .spyOn(api, 'reviewWish')
      .mockResolvedValueOnce({
        ...pendingWish,
        status: 'approved',
        costPoints: 45,
        parentNote: '加油攒积分，考完就兑现',
      })
      .mockResolvedValueOnce({
        ...returnWish,
        status: 'returned',
        parentNote: '这个有点大，我们周末一起挑个小号款',
      });
    const fulfillSpy = vi.spyOn(api, 'fulfillWish').mockResolvedValue({
      ...redeemWish,
      status: 'fulfilled',
      fulfilledAt: '2026-12-25T16:40:00+08:00',
    });

    renderParentApp('/parent/wishes');

    // Approve & price pending wish
    const pendingCard = await screen.findByTestId('parent-wish-w-pending');
    fireEvent.change(within(pendingCard).getByLabelText('定价（心愿积分）'), {
      target: { value: '45' },
    });
    fireEvent.change(within(pendingCard).getByLabelText('家长留言'), {
      target: { value: '加油攒积分，考完就兑现' },
    });
    fireEvent.click(within(pendingCard).getByRole('button', { name: '审核通过并定价' }));

    await waitFor(() => {
      expect(reviewSpy).toHaveBeenCalledWith('tok-parent', 'w-pending', {
        action: 'approve',
        costPoints: 45,
        parentNote: '加油攒积分，考完就兑现',
      });
    });

    // Return wish requires non-empty parentNote
    const returnCard = screen.getByTestId('parent-wish-w-return');
    fireEvent.click(within(returnCard).getByRole('button', { name: '退回商量' }));
    expect(within(returnCard).getByRole('alert')).toHaveTextContent(/留言/);

    fireEvent.change(within(returnCard).getByLabelText('家长留言'), {
      target: { value: '这个有点大，我们周末一起挑个小号款' },
    });
    fireEvent.click(within(returnCard).getByRole('button', { name: '退回商量' }));
    await waitFor(() => {
      expect(reviewSpy).toHaveBeenLastCalledWith('tok-parent', 'w-return', {
        action: 'return',
        parentNote: '这个有点大，我们周末一起挑个小号款',
      });
    });

    // Fulfill redeem request
    const redeemCard = screen.getByTestId('parent-wish-w-redeem');
    fireEvent.click(within(redeemCard).getByRole('button', { name: '确认已线下兑现' }));
    await waitFor(() => {
      expect(fulfillSpy).toHaveBeenCalledWith('tok-parent', 'w-redeem');
    });

    // History item rendered
    expect(screen.getByText('草莓味奶茶')).toBeInTheDocument();
  });

  it('ReviewQueuePage supports approve-only (praise: false) and reuses identical praiseId when retrying failed completed-task praise', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const hwTask = makeTask({
      id: 't-hw-only',
      title: '英语默写订正',
      verificationType: 'quality_review',
      status: 'submitted_precredited',
      submittedAt: '2026-12-25T16:20:00+08:00',
    });
    const completedHabit = makeTask({
      id: 't-habit-retry',
      title: '跳绳打卡',
      verificationType: 'habit_checkin',
      status: 'completed',
      submittedNote: '跳了 300 个',
      approvedAt: '2026-12-25T15:30:00+08:00',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [hwTask, completedHabit],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getPendingReviewTasks').mockResolvedValue({
      tasks: [hwTask],
    });

    const approveSpy = vi.spyOn(api, 'approveTask').mockResolvedValue({
      task: { ...hwTask, status: 'completed' },
      restoredWishPoints: 0,
      praiseGranted: false,
      wallet: makeWallet(),
    });
    const praiseSpy = vi
      .spyOn(api, 'praiseTask')
      .mockRejectedValueOnce(new Error('4G 超时'))
      .mockResolvedValueOnce({
        task: completedHabit,
        praiseGranted: true,
        message: '习惯坚持得很棒，给你点赞！',
        wallet: makeWallet({ availableRareBeads: 4 }),
      })
      .mockResolvedValueOnce({
        task: completedHabit,
        praiseGranted: true,
        message: '习惯坚持得很棒，给你点赞！',
        wallet: makeWallet({ availableRareBeads: 5 }),
      });

    renderParentApp('/parent/review');

    const hwCard = await screen.findByTestId('review-card-t-hw-only');
    fireEvent.click(within(hwCard).getByRole('button', { name: '仅验收通过' }));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('tok-parent', 't-hw-only', { praise: false });
    });

    // Expand completed records and trigger praise that fails first, then retries
    fireEvent.click(screen.getByRole('button', { name: /今日已验收 \/ 习惯打卡记录/ }));
    const praiseButtons = await screen.findAllByRole('button', { name: '赞赏' });
    fireEvent.click(praiseButtons[praiseButtons.length - 1]);
    expect(await screen.findByRole('alert')).toHaveTextContent('4G 超时');

    // Retry praise -> must reuse identical praiseId
    const retryButtons = screen.getAllByRole('button', { name: '赞赏' });
    fireEvent.click(retryButtons[retryButtons.length - 1]);
    await waitFor(() => {
      expect(praiseSpy).toHaveBeenCalledTimes(2);
    });
    const firstPraiseId = praiseSpy.mock.calls[0][2]?.praiseId;
    const secondPraiseId = praiseSpy.mock.calls[1][2]?.praiseId;
    expect(typeof firstPraiseId).toBe('string');
    expect(secondPraiseId).toBe(firstPraiseId);

    // After success, a subsequent praise generates a fresh praiseId
    const nextButtons = screen.getAllByRole('button', { name: '赞赏' });
    fireEvent.click(nextButtons[nextButtons.length - 1]);
    await waitFor(() => {
      expect(praiseSpy).toHaveBeenCalledTimes(3);
    });
    expect(praiseSpy.mock.calls[2][2]?.praiseId).not.toBe(firstPraiseId);
  });

  it('LiveDashboardPage reports base-bead-only feedback when reschedule response has onTimeBonusEligible=false', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const pendingTask = makeTask({
      id: 't-no-bonus',
      title: '练字 15 分钟',
      status: 'pending',
      onTimeBonusEligible: false,
      plannedStartAt: '2026-12-25T17:00:00+08:00',
      latestDeadlineAt: '2026-12-25T20:00:00+08:00',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [pendingTask],
      reworkTasks: [],
    });
    vi.spyOn(api, 'parentRescheduleTask').mockResolvedValue({
      ...pendingTask,
      plannedStartAt: '2026-12-25T18:00:00+08:00',
      latestDeadlineAt: '2026-12-25T21:00:00+08:00',
      onTimeBonusEligible: false,
    });

    renderParentApp('/parent');

    const card = await screen.findByTestId('parent-task-t-no-bonus');
    fireEvent.click(within(card).getByRole('button', { name: '顺延/改时间' }));
    const dialog = screen.getByRole('dialog', { name: /顺延 \/ 调整时间/ });
    // Uncheck keep bonus
    fireEvent.click(within(dialog).getByRole('checkbox'));
    fireEvent.click(within(dialog).getByRole('button', { name: '确认调整' }));

    const status = await screen.findByRole('status');
    expect(status).toHaveTextContent('已按当前资格保留基础豆');
    expect(status).not.toHaveTextContent('准点加成已保留');
  });

  it('ParentAuthGate keeps stored token and offers retry on transient 5xx/network error, while clearing token on 401', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-weak-net');
    const onAuthToken = vi.fn();
    window.AndroidParentBridge = { onAuthToken };

    const checkSpy = vi
      .spyOn(api, 'checkParentAuth')
      .mockRejectedValueOnce(new ApiError(503, '服务暂时不可用'))
      .mockResolvedValueOnce({ ok: true, deviceLabel: '家长小米手机' });

    renderParentApp('/parent');

    expect(await screen.findByRole('alert')).toHaveTextContent('网络连接不稳定，点击重试连接家长端');
    expect(window.localStorage.getItem(PARENT_TOKEN_STORAGE_KEY)).toBe('tok-weak-net');
    expect(screen.queryByLabelText('家长口令')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重试连接' }));
    await waitFor(() => {
      expect(checkSpy).toHaveBeenCalledTimes(2);
    });
    expect(onAuthToken).toHaveBeenCalledWith('tok-weak-net');
    expect(await screen.findByText('当前空闲')).toBeInTheDocument();

    cleanup();
    // 401 must clear stored token and return to PIN gate
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-expired');
    checkSpy.mockRejectedValueOnce(new ApiError(401, '家长登录已失效'));
    renderParentApp('/parent');

    expect(await screen.findByLabelText('家长口令')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent('登录已过期，请重新输入家长口令');
    expect(window.localStorage.getItem(PARENT_TOKEN_STORAGE_KEY)).toBeNull();
  });

  it('ParentLayout discards stale in-flight getLiveStatus response resolving after a newer WS state_snapshot', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    let resolveStale!: (value: LiveStatusDTO) => void;
    const stalePromise = new Promise<LiveStatusDTO>((resolve) => {
      resolveStale = resolve;
    });
    vi.spyOn(api, 'getLiveStatus').mockReturnValueOnce(stalePromise);

    const activeTask = makeTask({
      id: 't-fresh',
      title: '古诗背诵',
      status: 'focusing',
    });

    renderParentApp('/parent');
    await waitFor(() => {
      expect(mockCreateWsClient).toHaveBeenCalledWith('parent', 'tok-parent');
    });

    // Newer WS snapshot arrives first while initial HTTP request is still in-flight
    act(() => {
      emitWsEvent({
        type: 'state_snapshot',
        timestamp: '2026-12-25T16:45:00+08:00',
        payload: makeLiveStatus({
          state: 'focusing',
          activeTask,
          elapsedSeconds: 180,
          pendingReviewCount: 3,
        }) as unknown as Record<string, unknown>,
      });
    });

    expect(await screen.findByText(/正在专注：古诗背诵/)).toBeInTheDocument();

    // Now the older HTTP response resolves with idle/0 — must be ignored
    await act(async () => {
      resolveStale(
        makeLiveStatus({
          state: 'idle',
          activeTask: null,
          elapsedSeconds: 0,
          pendingReviewCount: 0,
        }),
      );
      await Promise.resolve();
    });

    expect(screen.getByText(/正在专注：古诗背诵/)).toBeInTheDocument();
    expect(screen.queryByText('当前空闲')).not.toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: '家长端导航' });
    expect(within(nav).getByRole('link', { name: '待验收（3）' })).toBeInTheDocument();
  });

  it('ReviewQueuePage shows cross-day submitted_precredited tasks with date label and allows approval', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const yesterdaySubmitted = makeTask({
      id: 't-yesterday-review',
      scheduledDate: '2026-12-24',
      title: '昨天的英语听写',
      verificationType: 'quality_review',
      status: 'submitted_precredited',
      submittedImageUrl: '/uploads/yesterday.jpg',
      submittedAt: '2026-12-24T20:15:00+08:00',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getPendingReviewTasks')
      .mockResolvedValueOnce({ tasks: [yesterdaySubmitted] })
      .mockResolvedValue({ tasks: [] });
    const approveSpy = vi.spyOn(api, 'approveTask').mockResolvedValue({
      task: { ...yesterdaySubmitted, status: 'completed' },
      restoredWishPoints: 0,
      praiseGranted: false,
      wallet: makeWallet(),
    });

    renderParentApp('/parent/review');

    const card = await screen.findByTestId('review-card-t-yesterday-review');
    expect(within(card).getByText('昨天的英语听写')).toBeInTheDocument();
    expect(within(card).getByText('12月24日 提交')).toBeInTheDocument();

    fireEvent.click(within(card).getByRole('button', { name: '仅验收通过' }));
    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('tok-parent', 't-yesterday-review', { praise: false });
      expect(screen.queryByTestId('review-card-t-yesterday-review')).not.toBeInTheDocument();
    });
  });

  it('TaskManagePage displays SCHEDULE_CONFLICT warning with conflicting items and retries with allowConflict=true', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });
    vi.spyOn(api, 'listTemplates').mockResolvedValue([]);

    const conflicts = [
      {
        id: 't-existing',
        title: '英语听力 15 分钟',
        plannedStartAt: '2026-12-25T17:00:00+08:00',
        estimatedMinutes: 30,
      },
    ];

    const createAdhocSpy = vi
      .spyOn(api, 'createAdhocTask')
      .mockRejectedValueOnce(
        new ApiError(
          409,
          '该时间段与已有任务时间重叠，请确认是否仍要发布',
          'SCHEDULE_CONFLICT',
          conflicts,
        ),
      )
      .mockResolvedValueOnce(makeTask({ id: 'adhoc-override', title: '口算练习 2 页' }));

    renderParentApp('/parent/tasks');

    fireEvent.click(await screen.findByRole('button', { name: /\+ 派发任务/ }));
    const dialog = screen.getByRole('dialog', { name: '派发任务' });

    // Focus mode options use clear background-app semantics
    const focusSelect = within(dialog).getByLabelText('专注模式');
    expect(focusSelect).toHaveTextContent('防切出（纸质作业/阅读）');
    expect(focusSelect).toHaveTextContent('允许切后台/离屏（iPad内App/运动）');

    fireEvent.change(within(dialog).getByLabelText('任务标题'), {
      target: { value: '口算练习 2 页' },
    });
    fireEvent.change(within(dialog).getByLabelText(/开始时间/), {
      target: { value: '17:15' },
    });
    fireEvent.change(within(dialog).getByLabelText('最晚截止时间'), {
      target: { value: '20:30' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));

    // Conflict warning renders conflicting task title and Shanghai time range
    expect(await within(dialog).findByText('英语听力 15 分钟')).toBeInTheDocument();
    expect(within(dialog).getByText(/17:00\s*-\s*17:30/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '回去改时间' })).toBeInTheDocument();

    // Clicking "忽略冲突，仍要发布" retries with allowConflict: true
    fireEvent.click(within(dialog).getByRole('button', { name: '忽略冲突，仍要发布' }));

    await waitFor(() => {
      expect(createAdhocSpy).toHaveBeenCalledTimes(2);
    });
    expect(createAdhocSpy).toHaveBeenLastCalledWith(
      'tok-parent',
      expect.objectContaining({
        title: '口算练习 2 页',
        plannedStartHhmm: '17:15',
        latestDeadlineHhmm: '20:30',
        allowConflict: true,
      }),
    );
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '派发任务' })).not.toBeInTheDocument();
    });
  });

  it('LiveDashboardPage supports force-stop (return to pending or withdraw) on active tasks and withdraw on pending tasks', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const focusingTask = makeTask({
      id: 't-active',
      title: '数学专注练习',
      status: 'focusing',
      sortOrder: 0,
    });
    const pendingTask = makeTask({
      id: 't-pending-withdraw',
      title: '临时加练口算',
      status: 'pending',
      sortOrder: 1,
    });
    const completedTask = makeTask({
      id: 't-done-locked',
      title: '已完成晨读',
      status: 'completed',
      sortOrder: 2,
    });

    let currentTasks: TaskInstanceDTO[] = [focusingTask, pendingTask, completedTask];
    vi.spyOn(api, 'getLiveStatus').mockImplementation(async () => {
      const active = currentTasks.find((t) => t.status === 'focusing') ?? null;
      return makeLiveStatus({
        state: active ? 'focusing' : 'idle',
        activeTask: active,
        elapsedSeconds: active ? 300 : 0,
      });
    });
    vi.spyOn(api, 'getTodayTasks').mockImplementation(async () => ({
      date: '2026-12-25',
      tasks: currentTasks,
      reworkTasks: [],
    }));

    const forceStopSpy = vi.spyOn(api, 'forceStopTask').mockImplementation(async (_tok, id) => {
      const updated = { ...focusingTask, id, status: 'pending' as const };
      currentTasks = currentTasks.map((t) => (t.id === id ? updated : t));
      return updated;
    });
    const withdrawSpy = vi.spyOn(api, 'withdrawTask').mockImplementation(async (_tok, id) => {
      const found = currentTasks.find((t) => t.id === id);
      currentTasks = currentTasks.filter((t) => t.id !== id);
      return { withdrawn: true, id, title: found?.title ?? '' };
    });

    renderParentApp('/parent');

    // Completed task must NOT offer force-stop or withdraw
    const doneCard = await screen.findByTestId('parent-task-t-done-locked');
    expect(within(doneCard).queryByRole('button', { name: '强制停止' })).not.toBeInTheDocument();
    expect(within(doneCard).queryByRole('button', { name: '撤回' })).not.toBeInTheDocument();

    // Active task card offers "强制停止" -> modal with 2 actions -> choose "停止专注，退回待开始"
    const activeCard = screen.getByTestId('parent-task-t-active');
    fireEvent.click(within(activeCard).getByRole('button', { name: '强制停止' }));

    const stopDialog = screen.getByRole('dialog', { name: '强制停止当前任务' });
    fireEvent.click(within(stopDialog).getByRole('button', { name: '停止专注，退回待开始' }));
    await waitFor(() => {
      expect(forceStopSpy).toHaveBeenCalledWith('tok-parent', 't-active');
    });

    // Simulate child starting focusing again -> open force-stop from top status card and choose "停止并撤回任务"
    currentTasks = currentTasks.map((t) =>
      t.id === 't-active' ? { ...t, status: 'focusing' } : t,
    );
    act(() => {
      emitWsEvent({
        type: 'state_snapshot',
        timestamp: '2026-12-25T16:46:00+08:00',
        payload: makeLiveStatus({
          state: 'focusing',
          activeTask: focusingTask,
          elapsedSeconds: 30,
        }) as unknown as Record<string, unknown>,
      });
    });

    const forceStopButtons = await screen.findAllByRole('button', { name: '强制停止' });
    fireEvent.click(forceStopButtons[0]!);
    const stopDialog2 = screen.getByRole('dialog', { name: '强制停止当前任务' });
    fireEvent.click(within(stopDialog2).getByRole('button', { name: '停止并撤回任务' }));
    await waitFor(() => {
      expect(withdrawSpy).toHaveBeenCalledWith('tok-parent', 't-active');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('parent-task-t-active')).not.toBeInTheDocument();
    });

    // Pending task offers "撤回" -> confirms and calls api.withdrawTask
    const pendingCard = screen.getByTestId('parent-task-t-pending-withdraw');
    fireEvent.click(within(pendingCard).getByRole('button', { name: '撤回' }));
    const withdrawDialog = screen.getByRole('dialog', { name: '确认撤回任务' });
    fireEvent.click(within(withdrawDialog).getByRole('button', { name: '确认撤回' }));

    await waitFor(() => {
      expect(withdrawSpy).toHaveBeenCalledWith('tok-parent', 't-pending-withdraw');
    });
    await waitFor(() => {
      expect(screen.queryByTestId('parent-task-t-pending-withdraw')).not.toBeInTheDocument();
    });
  });

  it('ReviewQueuePage renders multi-photo thumbnail grid (共 3 张) and paginates PhotoLightbox cleanly with buttons and arrow keys', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const multiTask = makeTask({
      id: 't-multi-photo',
      title: '语文单元卷（3 页）',
      verificationType: 'quality_review',
      status: 'submitted_precredited',
      submittedImageUrl: '/uploads/p1.jpg',
      submittedImageUrls: ['/uploads/p1.jpg', '/uploads/p2.jpg', '/uploads/p3.jpg'],
      submittedAt: '2026-12-25T16:35:00+08:00',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [multiTask],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getPendingReviewTasks').mockResolvedValue({
      tasks: [multiTask],
    });

    renderParentApp('/parent/review');

    const card = await screen.findByTestId('review-card-t-multi-photo');
    expect(within(card).getByText('共 3 张')).toBeInTheDocument();

    const thumbButtons = within(card).getAllByRole('button', {
      name: /放大查看 语文单元卷（3 页） 第 \d+ 张照片/,
    });
    expect(thumbButtons).toHaveLength(3);

    // Click 1st thumbnail -> opens at 1 / 3
    fireEvent.click(thumbButtons[0]!);
    const lightbox = screen.getByRole('dialog', { name: '照片放大查看' });
    expect(within(lightbox).getByText('1 / 3')).toBeInTheDocument();
    expect(within(lightbox).getByRole('img')).toHaveAttribute('src', '/uploads/p1.jpg');

    const prevBtn = within(lightbox).getByRole('button', { name: '上一张' });
    const nextBtn = within(lightbox).getByRole('button', { name: '下一张' });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();

    // Next button -> 2 / 3
    fireEvent.click(nextBtn);
    expect(within(lightbox).getByText('2 / 3')).toBeInTheDocument();
    expect(within(lightbox).getByRole('img')).toHaveAttribute('src', '/uploads/p2.jpg');
    expect(prevBtn).toBeEnabled();

    // Keyboard ArrowRight -> 3 / 3, extra ArrowRight stays clamped at 3 / 3 (no crash)
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(lightbox).getByText('3 / 3')).toBeInTheDocument();
    expect(within(lightbox).getByRole('img')).toHaveAttribute('src', '/uploads/p3.jpg');
    expect(nextBtn).toBeDisabled();

    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(within(lightbox).getByText('3 / 3')).toBeInTheDocument();
    expect(within(lightbox).getByRole('img')).toHaveAttribute('src', '/uploads/p3.jpg');

    // Keyboard ArrowLeft -> 2 / 3
    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(within(lightbox).getByText('2 / 3')).toBeInTheDocument();
    expect(within(lightbox).getByRole('img')).toHaveAttribute('src', '/uploads/p2.jpg');
  });

  it('TaskManagePage clears stale conflict panel when parent edits non-time fields so edited title/beads are never dropped', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });
    vi.spyOn(api, 'listTemplates').mockResolvedValue([]);

    const conflicts = [
      {
        id: 't-existing',
        title: '英语听力 15 分钟',
        plannedStartAt: '2026-12-25T17:00:00+08:00',
        estimatedMinutes: 30,
      },
    ];
    const createAdhocSpy = vi
      .spyOn(api, 'createAdhocTask')
      .mockRejectedValueOnce(
        new ApiError(409, '时间冲突', 'SCHEDULE_CONFLICT', conflicts),
      )
      .mockRejectedValueOnce(
        new ApiError(409, '时间冲突', 'SCHEDULE_CONFLICT', conflicts),
      )
      .mockResolvedValueOnce(makeTask({ id: 'adhoc-edited', title: '口算练习 3 页', baseBeads: 5 }));

    renderParentApp('/parent/tasks');
    fireEvent.click(await screen.findByRole('button', { name: /\+ 派发任务/ }));
    const dialog = screen.getByRole('dialog', { name: '派发任务' });

    fireEvent.change(within(dialog).getByLabelText('任务标题'), { target: { value: '口算练习 2 页' } });
    fireEvent.change(within(dialog).getByLabelText(/开始时间/), { target: { value: '17:15' } });
    fireEvent.change(within(dialog).getByLabelText('最晚截止时间'), { target: { value: '20:30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));

    expect(await within(dialog).findByRole('button', { name: '忽略冲突，仍要发布' })).toBeInTheDocument();

    // Parent edits title & baseBeads after conflict alert appears -> stale conflict alert must clear
    fireEvent.change(within(dialog).getByLabelText('任务标题'), { target: { value: '口算练习 3 页' } });
    fireEvent.change(within(dialog).getByLabelText('基础豆数'), { target: { value: '5' } });
    expect(within(dialog).queryByRole('button', { name: '忽略冲突，仍要发布' })).not.toBeInTheDocument();

    // Re-submit -> gets fresh conflict -> ignore publishes LIVE edited values
    fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));
    fireEvent.click(await within(dialog).findByRole('button', { name: '忽略冲突，仍要发布' }));

    await waitFor(() => {
      expect(createAdhocSpy).toHaveBeenLastCalledWith(
        'tok-parent',
        expect.objectContaining({
          title: '口算练习 3 页',
          baseBeads: 5,
          allowConflict: true,
        }),
      );
    });
  });

  it('LiveDashboardPage does not show withdraw button on rework_required tasks (today or overnight)', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const todayRework = makeTask({
      id: 't-rework-today',
      title: '今日待补交作业',
      status: 'rework_required',
      reworkReason: '模糊',
    });
    const overnightRework = makeTask({
      id: 't-rework-old',
      scheduledDate: '2026-12-24',
      title: '昨日待补交作业',
      status: 'rework_required',
      reworkReason: '漏题',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [todayRework],
      reworkTasks: [overnightRework],
    });

    renderParentApp('/parent');
    const todayCard = await screen.findByTestId('parent-task-t-rework-today');
    const oldCard = screen.getByTestId('parent-task-t-rework-old');
    expect(within(todayCard).queryByRole('button', { name: '撤回' })).not.toBeInTheDocument();
    expect(within(oldCard).queryByRole('button', { name: '撤回' })).not.toBeInTheDocument();
  });

  it('LiveDashboardPage & ParentWishPage render child replies, allow parent replies, and ParentLayout toasts only child comment_added events', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const taskWithChildReply = makeTask({
      id: 't-parent-chat',
      title: '语文默写',
      status: 'completed',
      comments: [
        {
          id: 'tc-1',
          targetType: 'task',
          targetId: 't-parent-chat',
          authorRole: 'child',
          kind: 'reply',
          content: '妈妈我写完啦，谢谢夸夸！',
          createdAt: '2026-12-25T16:10:00+08:00',
        },
      ],
    });
    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [taskWithChildReply],
      reworkTasks: [],
    });

    const parentTaskReplySpy = vi.spyOn(api, 'addParentTaskComment').mockResolvedValue({
      id: 'tc-2',
      targetType: 'task',
      targetId: 't-parent-chat',
      authorRole: 'parent',
      kind: 'reply',
      content: '晚上奖励一起拼豆！',
      createdAt: '2026-12-25T16:12:00+08:00',
    });

    renderParentApp('/parent');
    const taskCard = await screen.findByTestId('parent-task-t-parent-chat');
    expect(within(taskCard).getByText('妈妈我写完啦，谢谢夸夸！')).toBeInTheDocument();

    fireEvent.click(within(taskCard).getByRole('button', { name: '回复' }));
    fireEvent.change(within(taskCard).getByPlaceholderText(/写一句回复/), {
      target: { value: '晚上奖励一起拼豆！' },
    });
    fireEvent.click(within(taskCard).getByRole('button', { name: '发送' }));

    await waitFor(() => {
      expect(parentTaskReplySpy).toHaveBeenCalledWith(
        'tok-parent',
        't-parent-chat',
        '晚上奖励一起拼豆！',
      );
    });

    // WS comment_added from parent must NOT toast parent
    act(() => {
      emitWsEvent({
        type: 'comment_added',
        timestamp: '2026-12-25T16:13:00+08:00',
        taskId: 't-parent-chat',
        message: '家长回复了「语文默写」：我自己的回复',
        payload: {
          targetType: 'task',
          targetId: 't-parent-chat',
          comment: {
            id: 'tc-self',
            targetType: 'task',
            targetId: 't-parent-chat',
            authorRole: 'parent',
            kind: 'reply',
            content: '我自己的回复',
            createdAt: '2026-12-25T16:13:00+08:00',
          },
        },
      });
    });
    expect(screen.queryByText('家长回复了「语文默写」：我自己的回复')).not.toBeInTheDocument();

    // WS comment_added from child MUST toast parent
    act(() => {
      emitWsEvent({
        type: 'comment_added',
        timestamp: '2026-12-25T16:14:00+08:00',
        taskId: 't-parent-chat',
        message: '孩子回复了「语文默写」：太棒啦！',
        payload: {
          targetType: 'task',
          targetId: 't-parent-chat',
          comment: {
            id: 'tc-child2',
            targetType: 'task',
            targetId: 't-parent-chat',
            authorRole: 'child',
            kind: 'reply',
            content: '太棒啦！',
            createdAt: '2026-12-25T16:14:00+08:00',
          },
        },
      });
    });
    expect(await screen.findByText('孩子回复了「语文默写」：太棒啦！')).toBeInTheDocument();

    // Also verify ParentWishPage reply
    cleanup();
    const wishWithReply = makeWish({
      id: 'w-parent-chat',
      title: '周末猫咖',
      status: 'approved',
      costPoints: 35,
      comments: [
        {
          id: 'wc-1',
          targetType: 'wish',
          targetId: 'w-parent-chat',
          authorRole: 'child',
          kind: 'reply',
          content: '我快攒够积分啦！',
          createdAt: '2026-12-25T16:15:00+08:00',
        },
      ],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [wishWithReply],
      pinnedWish: null,
      wishPoints: 30,
    });
    const parentWishReplySpy = vi.spyOn(api, 'addParentWishComment').mockResolvedValue({
      id: 'wc-2',
      targetType: 'wish',
      targetId: 'w-parent-chat',
      authorRole: 'parent',
      kind: 'reply',
      content: '差 5 分就出发！',
      createdAt: '2026-12-25T16:16:00+08:00',
    });

    renderParentApp('/parent/wishes');
    expect(await screen.findByText('我快攒够积分啦！')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '回复' }));
    fireEvent.change(screen.getByPlaceholderText(/写一句回复/), {
      target: { value: '差 5 分就出发！' },
    });
    fireEvent.click(screen.getByRole('button', { name: '发送' }));

    await waitFor(() => {
      expect(parentWishReplySpy).toHaveBeenCalledWith(
        'tok-parent',
        'w-parent-chat',
        '差 5 分就出发！',
      );
    });
  });

  it('PhotoLightbox supports 2-finger pinch zoom (1x-4x), 1-finger pan when zoomed, double-tap toggle, toolbar zoom controls, and resets on photo switch', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });

    const multiTask = makeTask({
      id: 't-zoom',
      title: '数学竖式练习',
      verificationType: 'quality_review',
      status: 'submitted_precredited',
      submittedImageUrl: '/uploads/z1.jpg',
      submittedImageUrls: ['/uploads/z1.jpg', '/uploads/z2.jpg'],
      submittedAt: '2026-12-25T16:35:00+08:00',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [multiTask],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getPendingReviewTasks').mockResolvedValue({
      tasks: [multiTask],
    });

    renderParentApp('/parent/review');
    const card = await screen.findByTestId('review-card-t-zoom');
    const thumbs = within(card).getAllByRole('button', { name: /放大查看 数学竖式练习/ });
    fireEvent.click(thumbs[0]!);

    const lightbox = screen.getByRole('dialog', { name: '照片放大查看' });
    const stage = within(lightbox).getByTestId('lightbox-stage');
    vi.spyOn(stage, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      top: 0,
      left: 0,
      right: 360,
      bottom: 500,
      width: 360,
      height: 500,
      toJSON: () => ({}),
    });

    const zoomInBtn = within(lightbox).getByRole('button', { name: '放大' });
    const zoomOutBtn = within(lightbox).getByRole('button', { name: '缩小' });
    const resetBtn = within(lightbox).getByRole('button', { name: /重置缩放/ });
    const img = within(lightbox).getByRole('img');

    expect(resetBtn).toHaveTextContent('100%');
    expect(zoomOutBtn).toBeDisabled();

    // Toolbar zoom in steps 100% -> 150% -> ... -> 400% clamped
    fireEvent.click(zoomInBtn);
    expect(resetBtn).toHaveTextContent('150%');
    for (let i = 0; i < 8; i += 1) {
      fireEvent.click(zoomInBtn);
    }
    expect(resetBtn).toHaveTextContent('400%');
    expect(zoomInBtn).toBeDisabled();

    // Click percentage badge resets back to 100%
    fireEvent.click(resetBtn);
    expect(resetBtn).toHaveTextContent('100%');

    // Two-finger pinch zoom: 100px -> 200px => 200%
    fireEvent.touchStart(stage, {
      touches: [
        { clientX: 100, clientY: 200 },
        { clientX: 200, clientY: 200 },
      ],
    });
    fireEvent.touchMove(stage, {
      touches: [
        { clientX: 50, clientY: 200 },
        { clientX: 250, clientY: 200 },
      ],
    });
    expect(resetBtn).toHaveTextContent('200%');

    // Pinch further past 4x => clamped at 400%
    fireEvent.touchMove(stage, {
      touches: [
        { clientX: 0, clientY: 200 },
        { clientX: 600, clientY: 200 },
      ],
    });
    expect(resetBtn).toHaveTextContent('400%');
    fireEvent.touchEnd(stage, { touches: [] });

    // Single-finger drag while zoomed updates translation offset
    fireEvent.touchStart(stage, {
      touches: [{ clientX: 180, clientY: 250 }],
    });
    fireEvent.touchMove(stage, {
      touches: [{ clientX: 230, clientY: 210 }],
    });
    fireEvent.touchEnd(stage, { touches: [] });
    expect(img.style.transform).toContain('translate3d(50px, -40px, 0)');
    expect(img.style.transform).toContain('scale(4)');

    // Pinch down below 1x => clamps to 100% and resets translation to (0px, 0px)
    fireEvent.touchStart(stage, {
      touches: [
        { clientX: 50, clientY: 200 },
        { clientX: 250, clientY: 200 },
      ],
    });
    fireEvent.touchMove(stage, {
      touches: [
        { clientX: 140, clientY: 200 },
        { clientX: 160, clientY: 200 },
      ],
    });
    fireEvent.touchEnd(stage, { touches: [] });
    expect(resetBtn).toHaveTextContent('100%');
    expect(img.style.transform).toContain('translate3d(0px, 0px, 0)');

    // Double-tap / double-click toggles 100% <-> 250%
    fireEvent.doubleClick(stage);
    expect(resetBtn).toHaveTextContent('250%');

    // Switching to next photo resets zoom back to 100%
    fireEvent.click(within(lightbox).getByRole('button', { name: '下一张' }));
    expect(resetBtn).toHaveTextContent('100%');
    expect(within(lightbox).getByRole('img')).toHaveAttribute('src', '/uploads/z2.jpg');

    // Real touch double-tap followed by browser synthetic dblclick must stay at 250% (not bounce back to 100%)
    fireEvent.touchStart(stage, { touches: [{ clientX: 180, clientY: 250 }] });
    fireEvent.touchEnd(stage, { touches: [] });
    vi.advanceTimersByTime(100);
    fireEvent.touchStart(stage, { touches: [{ clientX: 180, clientY: 250 }] });
    fireEvent.touchEnd(stage, { touches: [] });
    fireEvent.doubleClick(stage);
    expect(resetBtn).toHaveTextContent('250%');
  });

  it('TaskManagePage supports uploading attachments, graceful HTTP voice fallback, and MediaRecorder voice memo upload', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });
    vi.spyOn(api, 'listTemplates').mockResolvedValue([]);

    const pdfAttachment = {
      id: 'att-pdf-1',
      url: '/uploads/sheet.pdf',
      kind: 'document' as const,
      name: '数学卷子.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12000,
    };
    const voiceAttachment = {
      id: 'att-voice-1',
      url: '/uploads/voice.webm',
      kind: 'audio' as const,
      name: '家长语音叮嘱.webm',
      mimeType: 'audio/webm',
      sizeBytes: 8400,
    };

    const uploadAttSpy = vi
      .spyOn(api, 'uploadAttachment')
      .mockResolvedValueOnce({ attachment: pdfAttachment })
      .mockResolvedValueOnce({ attachment: voiceAttachment });
    const createAdhocSpy = vi.spyOn(api, 'createAdhocTask').mockResolvedValue(
      makeTask({
        id: 't-with-att',
        title: '完成试卷',
        attachments: [pdfAttachment, voiceAttachment],
      }),
    );

    const origSecure = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    const origMediaRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

    try {
      // 1. Non-secure HTTP context -> tapping 录制语音 shows calm fallback guidance
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: false });
      renderParentApp('/parent/tasks');

      fireEvent.click(await screen.findByRole('button', { name: /\+ 派发任务/ }));
      const dialog = screen.getByRole('dialog', { name: '派发任务' });
      fireEvent.click(within(dialog).getByRole('button', { name: /录制语音/ }));
      expect(await within(dialog).findByText(/HTTPS/)).toBeInTheDocument();

      // Upload a PDF file
      const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput).toBeTruthy();
      expect(fileInput.multiple).toBe(true);
      const pdfFile = new File(['%PDF-1.4'], '数学卷子.pdf', { type: 'application/pdf' });
      fireEvent.change(fileInput, { target: { files: [pdfFile] } });

      await waitFor(() => {
        expect(uploadAttSpy).toHaveBeenCalledTimes(1);
      });
      expect(await within(dialog).findByText('数学卷子.pdf')).toBeInTheDocument();

      // 2. Secure context with mocked MediaRecorder -> start & stop records and uploads voice memo
      const stopTrackSpy = vi.fn();
      const mockStream = { getTracks: () => [{ stop: stopTrackSpy }] };
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: vi.fn(async () => mockStream) },
      });

      class FakeMediaRecorder {
        static isTypeSupported = () => true;
        mimeType = 'audio/webm';
        state: 'inactive' | 'recording' = 'inactive';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['audio-bytes'], { type: 'audio/webm' }) });
          this.onstop?.();
        }
      }
      (globalThis as { MediaRecorder?: unknown }).MediaRecorder = FakeMediaRecorder;

      fireEvent.click(within(dialog).getByRole('button', { name: /录制语音/ }));
      const stopBtn = await within(dialog).findByRole('button', { name: /停止录音/ });
      fireEvent.click(stopBtn);

      await waitFor(() => {
        expect(uploadAttSpy).toHaveBeenCalledTimes(2);
      });
      expect(stopTrackSpy).toHaveBeenCalled();
      expect(await within(dialog).findByText('家长语音叮嘱.webm')).toBeInTheDocument();
      // Instant audio preview player must render inside CreateTaskModal
      const audioEl = dialog.querySelector('audio') as HTMLAudioElement | null;
      expect(audioEl).toBeTruthy();
      expect(audioEl?.getAttribute('src')).toBe('/uploads/voice.webm');

      // Submit ad-hoc task with both attachments
      fireEvent.change(within(dialog).getByLabelText('任务标题'), {
        target: { value: '完成试卷' },
      });
      fireEvent.change(within(dialog).getByLabelText('最晚截止时间'), {
        target: { value: '20:30' },
      });
      fireEvent.click(within(dialog).getByRole('button', { name: '确认派发' }));

      await waitFor(() => {
        expect(createAdhocSpy).toHaveBeenCalledWith(
          'tok-parent',
          expect.objectContaining({
            title: '完成试卷',
            attachments: [pdfAttachment, voiceAttachment],
          }),
        );
      });
    } finally {
      if (origSecure) Object.defineProperty(window, 'isSecureContext', origSecure);
      (globalThis as { MediaRecorder?: unknown }).MediaRecorder = origMediaRecorder;
      if (origMediaDevices) Object.defineProperty(navigator, 'mediaDevices', origMediaDevices);
    }
  });

  it('cleans up mic stream if CreateTaskModal closes during pending getUserMedia and recovers on recorder error', async () => {
    window.localStorage.setItem(PARENT_TOKEN_STORAGE_KEY, 'tok-parent');
    vi.spyOn(api, 'checkParentAuth').mockResolvedValue({ ok: true, deviceLabel: '家长小米手机' });
    vi.spyOn(api, 'listTemplates').mockResolvedValue([]);

    const origSecure = Object.getOwnPropertyDescriptor(window, 'isSecureContext');
    const origMediaRecorder = (globalThis as { MediaRecorder?: unknown }).MediaRecorder;
    const origMediaDevices = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');

    try {
      Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });

      // Part A: unmount while getUserMedia is still pending -> stream tracks stopped on resolve
      const pendingTrackStop = vi.fn();
      let resolveStream!: (stream: { getTracks: () => Array<{ stop: () => void }> }) => void;
      const getUserMediaMock = vi.fn(
        () =>
          new Promise<{ getTracks: () => Array<{ stop: () => void }> }>((resolve) => {
            resolveStream = resolve;
          }),
      );
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: getUserMediaMock },
      });

      const recorderHolder: {
        current: {
          onerror: ((e?: unknown) => void) | null;
          state: 'inactive' | 'recording';
        } | null;
      } = { current: null };
      class ErrorableMediaRecorder {
        static isTypeSupported = () => true;
        mimeType = 'audio/webm';
        state: 'inactive' | 'recording' = 'inactive';
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        onerror: ((e?: unknown) => void) | null = null;
        constructor() {
          recorderHolder.current = this;
        }
        start() {
          this.state = 'recording';
        }
        stop() {
          this.state = 'inactive';
        }
      }
      (globalThis as { MediaRecorder?: unknown }).MediaRecorder = ErrorableMediaRecorder;

      renderParentApp('/parent/tasks');
      fireEvent.click(await screen.findByRole('button', { name: /\+ 派发任务/ }));
      const dialogA = screen.getByRole('dialog', { name: '派发任务' });
      fireEvent.click(within(dialogA).getByRole('button', { name: /录制语音/ }));
      // Double-click while getUserMedia pending must not call getUserMedia twice
      fireEvent.click(within(dialogA).getByRole('button', { name: /录制语音|请求麦克风/ }));
      expect(getUserMediaMock).toHaveBeenCalledTimes(1);

      // Close modal before getUserMedia resolves
      fireEvent.click(within(dialogA).getByRole('button', { name: '取消' }));
      resolveStream({ getTracks: () => [{ stop: pendingTrackStop }] });
      await waitFor(() => {
        expect(pendingTrackStop).toHaveBeenCalledTimes(1);
      });

      // Part B: recorder.onerror resets recording state and re-enables submit
      const errTrackStop = vi.fn();
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: errTrackStop }] })),
        },
      });
      fireEvent.click(screen.getByRole('button', { name: /\+ 派发任务/ }));
      const dialogB = screen.getByRole('dialog', { name: '派发任务' });
      fireEvent.click(within(dialogB).getByRole('button', { name: /录制语音/ }));
      await within(dialogB).findByRole('button', { name: /停止录音/ });

      expect(recorderHolder.current?.onerror).toBeTypeOf('function');
      recorderHolder.current?.onerror?.(new Event('error'));

      await waitFor(() => {
        expect(within(dialogB).getByRole('button', { name: /录制语音/ })).toBeInTheDocument();
      });
      expect(errTrackStop).toHaveBeenCalled();
    } finally {
      if (origSecure) Object.defineProperty(window, 'isSecureContext', origSecure);
      (globalThis as { MediaRecorder?: unknown }).MediaRecorder = origMediaRecorder;
      if (origMediaDevices) Object.defineProperty(navigator, 'mediaDevices', origMediaDevices);
    }
  });
});
