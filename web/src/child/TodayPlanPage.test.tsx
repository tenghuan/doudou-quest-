import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { RealtimeEvent, TaskInstanceDTO, WishDTO } from '@doudou/shared';
import { api, type CanvasStateResponse, type ListWishesResponse, type TodayTasksResponse } from '../lib/api';
import type { PwaCapabilities } from '../lib/pwaSupport';
import { ChildLayout } from './ChildLayout';
import { TodayPlanPage } from './TodayPlanPage';

const wsHandlers = new Map<string, Set<(event: RealtimeEvent) => void>>();
const wsAnyHandlers = new Set<(event: RealtimeEvent) => void>();
const mockWsClose = vi.fn();

vi.mock('../lib/wsClient', () => ({
  createWsClient: vi.fn(() => ({
    on: (type: string, handler: (event: RealtimeEvent) => void) => {
      let set = wsHandlers.get(type);
      if (!set) {
        set = new Set();
        wsHandlers.set(type, set);
      }
      set.add(handler);
      return () => set?.delete(handler);
    },
    onAny: (handler: (event: RealtimeEvent) => void) => {
      wsAnyHandlers.add(handler);
      return () => wsAnyHandlers.delete(handler);
    },
    onStateChange: () => () => {},
    getState: () => 'open',
    close: mockWsClose,
  })),
}));

const mockGetPwaCapabilities = vi.fn<() => PwaCapabilities>();
const mockSubscribeChildPush = vi.fn();

vi.mock('../lib/pwaSupport', () => ({
  getPwaCapabilities: () => mockGetPwaCapabilities(),
  subscribeChildPush: () => mockSubscribeChildPush(),
}));

function emitWsEvent(event: RealtimeEvent) {
  wsHandlers.get(event.type)?.forEach((fn) => fn(event));
  wsAnyHandlers.forEach((fn) => fn(event));
}

function makeTask(overrides: Partial<TaskInstanceDTO> = {}): TaskInstanceDTO {
  return {
    id: 'task-1',
    templateId: 'tpl-1',
    scheduledDate: '2026-12-25',
    title: '英语听力 15 分钟',
    verificationType: 'habit_checkin',
    focusMode: 'offscreen_timer',
    timingSemantic: 'duration_target',
    estimatedMinutes: 15,
    baseBeads: 3,
    graceMinutes: 10,
    plannedStartAt: '2026-12-25T16:30:00+08:00',
    latestDeadlineAt: '2026-12-25T20:00:00+08:00',
    sortOrder: 0,
    status: 'pending',
    onTimeBonusEligible: true,
    onTimeRareBeads: 0,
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

function makeWish(overrides: Partial<WishDTO> = {}): WishDTO {
  return {
    id: 'wish-1',
    title: '奶油风贴纸套装',
    note: '想要淡紫色系列',
    imageUrl: null,
    status: 'approved',
    costPoints: 40,
    parentNote: null,
    isPinned: true,
    createdAt: '2026-12-20T10:00:00+08:00',
    reviewedAt: '2026-12-20T11:00:00+08:00',
    redeemedAt: null,
    fulfilledAt: null,
    ...overrides,
  };
}

function makeCanvasState(overrides: Partial<CanvasStateResponse['wallet']> = {}): CanvasStateResponse {
  return {
    wallet: {
      totalBaseBeadsEarned: 12,
      totalRareBeadsEarned: 4,
      placedBaseBeads: 5,
      placedRareBeads: 1,
      availableBaseBeads: 7,
      availableRareBeads: 3,
      totalWishPointsEarned: 20,
      spentWishPoints: 0,
      rolledBackWishPoints: 0,
      wishPointsBalance: 20,
      ...overrides,
    },
    patterns: [],
    activePatternId: null,
    activeProgress: null,
    progressList: [],
    gallery: [],
  };
}

function renderChildApp(initialEntry = '/child') {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/child" element={<ChildLayout />}>
          <Route index element={<TodayPlanPage />} />
          <Route path="focus/:taskId" element={<div data-testid="focus-page">专注页面</div>} />
          <Route path="wishes" element={<div data-testid="wishes-page">心愿页面</div>} />
          <Route path="beads" element={<div data-testid="beads-page">拼豆页面</div>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('Child TodayPlanPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    // 2026-12-25 16:10 Asia/Shanghai (20 min before 16:30 planned start)
    vi.setSystemTime(new Date('2026-12-25T16:10:00+08:00'));
    wsHandlers.clear();
    wsAnyHandlers.clear();
    mockWsClose.mockClear();
    mockSubscribeChildPush.mockReset();
    mockGetPwaCapabilities.mockReturnValue({
      isSecureContext: false,
      canPush: false,
      canWakeLock: false,
      isStandalone: false,
      statusHint: 'HTTPS 域名备案完成后即可开启 iPad 后台推送与自动常亮，当前不影响核心功能使用。',
    });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders pinned wish progress bar and places overnight rework_required task in top 待补充 section', async () => {
    const overnightRework = makeTask({
      id: 'rework-prev',
      scheduledDate: '2026-12-24',
      title: '语文生字听写',
      verificationType: 'quality_review',
      status: 'rework_required',
      reworkReason: '第 2 行有点糊，再拍一张清晰一点的～',
    });
    const todayRework = makeTask({
      id: 'rework-today',
      scheduledDate: '2026-12-25',
      title: '数学口算订正',
      verificationType: 'quality_review',
      status: 'rework_required',
      reworkReason: '第 5 题过程没拍全',
    });
    const normalTask = makeTask({
      id: 'task-normal',
      title: '阅读课外书 20 分钟',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      plannedStartAt: '2026-12-25T17:00:00+08:00',
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [todayRework, normalTask],
      reworkTasks: [overnightRework],
    } satisfies TodayTasksResponse);

    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [makeWish()],
      pinnedWish: makeWish({ costPoints: 40 }),
      wishPoints: 25,
    } satisfies ListWishesResponse);

    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState({ wishPointsBalance: 25 }).wallet);

    renderChildApp();

    // Pinned wish progress bar
    expect(await screen.findByText('奶油风贴纸套装')).toBeInTheDocument();
    expect(screen.getByText(/25\s*\/\s*40/)).toBeInTheDocument();
    expect(screen.getByText(/还差\s*15\s*心愿积分/)).toBeInTheDocument();
    const progress = screen.getByRole('progressbar');
    expect(progress).toHaveAttribute('aria-valuenow', '25');
    expect(progress).toHaveAttribute('aria-valuemax', '40');

    // Top 待补充 rework section renders both overnight and today rework tasks once each
    const reworkSection = screen.getByRole('region', { name: '待补充' });
    expect(within(reworkSection).getByText('语文生字听写')).toBeInTheDocument();
    expect(within(reworkSection).getByText('第 2 行有点糊，再拍一张清晰一点的～')).toBeInTheDocument();
    expect(within(reworkSection).getByText('数学口算订正')).toBeInTheDocument();
    expect(within(reworkSection).getByText('第 5 题过程没拍全')).toBeInTheDocument();

    const reworkLinks = within(reworkSection).getAllByRole('link', { name: '去补交照片' });
    expect(reworkLinks).toHaveLength(2);
    expect(reworkLinks[0]).toHaveAttribute('href', '/child/focus/rework-prev');
    expect(reworkLinks[1]).toHaveAttribute('href', '/child/focus/rework-today');

    // Ensure today rework task is not duplicated in regular task list
    expect(screen.getAllByText('数学口算订正')).toHaveLength(1);
    expect(screen.getByText('阅读课外书 20 分钟')).toBeInTheDocument();
  });

  it('shows live rare-bead decay badge and opens BufferPromptCard with "立刻开始" and one-time "再看 3 分钟收尾" when overdue', async () => {
    // Set current time to 16:42 (12 min past 16:30 planned start, grace=10 -> overdue!)
    vi.setSystemTime(new Date('2026-12-25T16:42:00+08:00'));

    const taskTier1 = makeTask({
      id: 't-tier1',
      title: '练琴 15 分钟',
      plannedStartAt: '2026-12-25T16:40:00+08:00', // +2m -> +2 闪光豆
      graceMinutes: 10,
      sortOrder: 0,
    });
    const taskOverdue = makeTask({
      id: 't-overdue',
      title: '数学口算',
      plannedStartAt: '2026-12-25T16:30:00+08:00', // +12m -> +1 闪光豆, grace=10 -> overdue
      graceMinutes: 10,
      bufferUsed: false,
      sortOrder: 1,
    });
    const taskBufferUsed = makeTask({
      id: 't-used',
      title: '写日记',
      plannedStartAt: '2026-12-25T16:00:00+08:00', // +42m -> 基础豆保留, overdue
      graceMinutes: 10,
      bufferUsed: true,
      sortOrder: 2,
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [taskTier1, taskOverdue, taskBufferUsed],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: makeWish({ costPoints: 20 }),
      wishPoints: 25,
    });
    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState().wallet);

    const activateBufferSpy = vi.spyOn(api, 'activateBuffer').mockResolvedValue({
      ...taskOverdue,
      status: 'buffer_active',
      bufferUsed: true,
      bufferExpiresAt: '2026-12-25T16:45:00+08:00',
    });

    renderChildApp();

    // Reachable wish CTA
    expect(await screen.findByRole('link', { name: /积分够啦！去兑现/ })).toHaveAttribute(
      'href',
      '/child/wishes',
    );

    // Check rare-bead decay badges
    const tier1Card = screen.getByTestId('task-card-t-tier1');
    expect(within(tier1Card).getByText('+2 闪光豆')).toBeInTheDocument();

    const overdueCard = screen.getByTestId('task-card-t-overdue');
    expect(within(overdueCard).getByText('+1 闪光豆')).toBeInTheDocument();

    const usedCard = screen.getByTestId('task-card-t-used');
    expect(within(usedCard).getByText('基础豆保留')).toBeInTheDocument();

    // BufferPromptCard on overdue task
    const startLink = within(overdueCard).getByRole('link', { name: '立刻开始' });
    expect(startLink).toHaveAttribute('href', '/child/focus/t-overdue');
    const bufferBtn = within(overdueCard).getByRole('button', { name: '再看 3 分钟收尾' });
    expect(bufferBtn).toBeEnabled();

    // Used buffer task disables the buffer button
    const usedBufferBtn = within(usedCard).queryByRole('button', { name: /再看 3 分钟收尾/ });
    expect(usedBufferBtn).toBeDisabled();

    // Click "再看 3 分钟收尾" and verify API call + live countdown
    fireEvent.click(bufferBtn);
    await waitFor(() => {
      expect(activateBufferSpy).toHaveBeenCalledWith('t-overdue');
    });
    expect(await within(overdueCard).findByText('3:00')).toBeInTheDocument();

    // Advance 5 seconds and check countdown + tier decay update
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    expect(within(overdueCard).getByText('2:55')).toBeInTheDocument();

    // Advance to +5m05s for tier1 (16:45:05) -> decays from +2 闪光豆 to +1 闪光豆
    act(() => {
      vi.advanceTimersByTime(180_000);
    });
    expect(within(tier1Card).getByText('+1 闪光豆')).toBeInTheDocument();
  });

  it('warns inside ScheduleEditorModal when postponing within 30 min that on-time bonus will be forfeited', async () => {
    // 16:10 is 20 min before 16:30 planned start -> INSIDE 30-min lock window!
    vi.setSystemTime(new Date('2026-12-25T16:10:00+08:00'));

    const task = makeTask({
      id: 't-lock',
      title: '背诵古诗',
      scheduledDate: '2026-12-25',
      plannedStartAt: '2026-12-25T16:30:00+08:00',
      latestDeadlineAt: '2026-12-25T19:00:00+08:00',
      onTimeBonusEligible: true,
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [task],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: null,
      wishPoints: 10,
    });
    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState().wallet);

    const rescheduleSpy = vi.spyOn(api, 'rescheduleChildTask').mockResolvedValue({
      ...task,
      plannedStartAt: '2026-12-25T17:00:00+08:00',
      onTimeBonusEligible: false,
    });

    renderChildApp();

    // Open ScheduleEditorModal
    const editBtn = await screen.findByRole('button', { name: '调时间' });
    fireEvent.click(editBtn);

    const dialog = screen.getByRole('dialog', { name: /调整计划开始时间/ });
    const timeInput = within(dialog).getByLabelText('新的开始时间');

    // Moving earlier reassures bonus is preserved
    fireEvent.change(timeInput, { target: { value: '16:15' } });
    expect(within(dialog).getByText(/保留「准点闪光豆」加成/)).toBeInTheDocument();

    // Moving past deadline is blocked
    fireEvent.change(timeInput, { target: { value: '19:30' } });
    expect(within(dialog).getByText(/不能晚于最晚截止时间/)).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: '保存新时间' })).toBeDisabled();

    // Moving later inside 30-min lock window displays non-blocking amber warning
    fireEvent.change(timeInput, { target: { value: '17:00' } });
    expect(
      within(dialog).getByText(
        '距离计划开始不足 30 分钟，往后推迟会取消本次「准点闪光豆」加成（基础拼豆仍保留）。如需家里临时改期可让家长端调整。',
      ),
    ).toBeInTheDocument();

    const saveBtn = within(dialog).getByRole('button', { name: '保存新时间' });
    expect(saveBtn).toBeEnabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(rescheduleSpy).toHaveBeenCalledWith('t-lock', {
        plannedStartAt: '2026-12-25T17:00:00+08:00',
      });
    });
  });

  it('shows HTTP transition notice & 2-step guide in settings modal, and shows toast on parent_praise WS event', async () => {
    const getTodaySpy = vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [makeTask()],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: null,
      wishPoints: 10,
    });
    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState().wallet);

    renderChildApp();
    await screen.findByText('英语听力 15 分钟');

    // Open top-right 提醒与安装 modal
    fireEvent.click(screen.getByRole('button', { name: '提醒与安装' }));
    const modal = screen.getByRole('dialog', { name: '提醒与安装' });
    expect(within(modal).getByText(/HTTPS 域名备案完成后即可开启/)).toBeInTheDocument();
    expect(within(modal).getByText(/添加到主屏幕/)).toBeInTheDocument();
    expect(within(modal).getByText(/分享/)).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('button', { name: '关闭' }));

    // Simulate parent praise WS event
    const initialCalls = getTodaySpy.mock.calls.length;
    act(() => {
      emitWsEvent({
        type: 'parent_praise',
        timestamp: '2026-12-25T16:11:00+08:00',
        taskId: 'task-1',
        message: '刚刚写得真工整！',
        payload: { praiseGranted: true },
      });
    });

    expect(await screen.findByText('刚刚写得真工整！')).toBeInTheDocument();
    expect(screen.getByText('+1 闪光豆！')).toBeInTheDocument();
    await waitFor(() => {
      expect(getTodaySpy.mock.calls.length).toBeGreaterThan(initialCalls);
    });
  });

  it('clears BufferPromptCard after task_overdue when child reschedules or receives parent reschedule via child_status_changed', async () => {
    // 16:35 is before plannedStart (16:30) + grace (10m) = 16:40, so overdue initially comes from WS
    vi.setSystemTime(new Date('2026-12-25T16:35:00+08:00'));

    const taskChildResched = makeTask({
      id: 't-child-resched',
      title: '练字 15 分钟',
      plannedStartAt: '2026-12-25T16:30:00+08:00',
      latestDeadlineAt: '2026-12-25T20:00:00+08:00',
      graceMinutes: 10,
      sortOrder: 0,
    });
    const taskParentResched = makeTask({
      id: 't-parent-resched',
      title: '跳绳 10 分钟',
      plannedStartAt: '2026-12-25T16:30:00+08:00',
      latestDeadlineAt: '2026-12-25T20:00:00+08:00',
      graceMinutes: 10,
      sortOrder: 1,
    });

    const getTodaySpy = vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [taskChildResched, taskParentResched],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: null,
      wishPoints: 10,
    });
    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState().wallet);

    const rescheduleSpy = vi.spyOn(api, 'rescheduleChildTask').mockResolvedValue({
      ...taskChildResched,
      plannedStartAt: '2026-12-25T17:30:00+08:00',
      onTimeBonusEligible: false,
    });

    renderChildApp();
    await screen.findByText('练字 15 分钟');

    // Emit WS task_overdue for both tasks
    act(() => {
      emitWsEvent({
        type: 'task_overdue',
        timestamp: '2026-12-25T16:35:00+08:00',
        taskId: 't-child-resched',
        message: '练字到时间啦',
        payload: { task: taskChildResched },
      });
      emitWsEvent({
        type: 'task_overdue',
        timestamp: '2026-12-25T16:35:00+08:00',
        taskId: 't-parent-resched',
        message: '跳绳到时间啦',
        // Omit payload.task to verify null-recorded overdue entries also clear on child_status_changed
      });
    });

    const childCard = screen.getByTestId('task-card-t-child-resched');
    const parentCard = screen.getByTestId('task-card-t-parent-resched');
    expect(within(childCard).getByRole('link', { name: '立刻开始' })).toBeInTheDocument();
    expect(within(parentCard).getByRole('link', { name: '立刻开始' })).toBeInTheDocument();

    // Child reschedules t-child-resched to 17:30
    fireEvent.click(within(childCard).getByRole('button', { name: '调时间' }));
    const dialog = screen.getByRole('dialog', { name: /调整计划开始时间/ });
    fireEvent.change(within(dialog).getByLabelText('新的开始时间'), { target: { value: '17:30' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '保存新时间' }));

    await waitFor(() => {
      expect(rescheduleSpy).toHaveBeenCalledWith('t-child-resched', {
        plannedStartAt: '2026-12-25T17:30:00+08:00',
      });
    });

    // Child-rescheduled task exits BufferPromptCard and shows normal "开始专注"
    expect(await within(childCard).findByRole('link', { name: '开始专注' })).toBeInTheDocument();
    expect(within(childCard).queryByRole('link', { name: '立刻开始' })).not.toBeInTheDocument();

    // Parent reschedules t-parent-resched to 18:00 via WS child_status_changed
    const updatedParentTask = {
      ...taskParentResched,
      plannedStartAt: '2026-12-25T18:00:00+08:00',
    };
    getTodaySpy.mockResolvedValue({
      date: '2026-12-25',
      tasks: [
        { ...taskChildResched, plannedStartAt: '2026-12-25T17:30:00+08:00' },
        updatedParentTask,
      ],
      reworkTasks: [],
    });

    act(() => {
      emitWsEvent({
        type: 'child_status_changed',
        timestamp: '2026-12-25T16:36:00+08:00',
        taskId: 't-parent-resched',
        payload: { task: updatedParentTask },
      });
    });

    await waitFor(() => {
      expect(within(parentCard).getByRole('link', { name: '开始专注' })).toBeInTheDocument();
    });
    expect(within(parentCard).queryByRole('link', { name: '立刻开始' })).not.toBeInTheDocument();
  });

  it('normalizes equal sortOrder without clobbering completed tasks and reloads server order on reorder failure', async () => {
    const completedTask = makeTask({
      id: 't-done',
      title: '已完成晨读',
      status: 'completed',
      sortOrder: 0,
      createdAt: '2026-12-25T00:00:00+08:00',
    });
    const pendingA = makeTask({
      id: 't-a',
      title: '任务 A',
      status: 'pending',
      sortOrder: 0,
      createdAt: '2026-12-25T00:01:00+08:00',
    });
    const pendingB = makeTask({
      id: 't-b',
      title: '任务 B',
      status: 'pending',
      sortOrder: 0,
      createdAt: '2026-12-25T00:02:00+08:00',
    });

    const getTodaySpy = vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [completedTask, pendingA, pendingB],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: null,
      wishPoints: 10,
    });
    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState().wallet);

    const rescheduleSpy = vi
      .spyOn(api, 'rescheduleChildTask')
      .mockResolvedValueOnce({ ...pendingB, sortOrder: 1 })
      .mockResolvedValueOnce({ ...pendingA, sortOrder: 2 });

    renderChildApp();
    await screen.findByText('任务 B');

    // Move pendingB up: must preserve completedTask at sortOrder 0 (assign pendingB -> 1, pendingA -> 2)
    fireEvent.click(screen.getByRole('button', { name: '上移 任务 B' }));

    await waitFor(() => {
      expect(rescheduleSpy).toHaveBeenCalledTimes(2);
    });
    expect(rescheduleSpy).toHaveBeenCalledWith('t-b', { sortOrder: 1 });
    expect(rescheduleSpy).toHaveBeenCalledWith('t-a', { sortOrder: 2 });

    // Confirm rendered order: 已完成晨读 -> 任务 B -> 任务 A
    await waitFor(() => {
      const titles = screen.getAllByRole('heading', { level: 3 }).map((el) => el.textContent);
      expect(titles).toEqual(['已完成晨读', '任务 B', '任务 A']);
    });

    // Simulate partial failure when moving 任务 A back up: triggers loadData(false) resync
    const callsBeforeFail = getTodaySpy.mock.calls.length;
    rescheduleSpy
      .mockResolvedValueOnce({ ...pendingA, sortOrder: 1 })
      .mockRejectedValueOnce(new Error('网络开小差了'));

    fireEvent.click(screen.getByRole('button', { name: '上移 任务 A' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('网络开小差了');
    await waitFor(() => {
      expect(getTodaySpy.mock.calls.length).toBeGreaterThan(callsBeforeFail);
    });
  });

  it('renders parent comments on task cards, lets child quick-reply and custom-reply, and toasts only parent comment_added events', async () => {
    const taskWithComments = makeTask({
      id: 't-chat',
      title: '数学同步练习',
      status: 'completed',
      comments: [
        {
          id: 'c-1',
          targetType: 'task',
          targetId: 't-chat',
          authorRole: 'parent',
          kind: 'praise',
          content: '今天字写得很工整，赞！',
          createdAt: '2026-12-25T16:05:00+08:00',
        },
      ],
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [taskWithComments],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: null,
      wishPoints: 10,
    });
    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState().wallet);

    const replySpy = vi
      .spyOn(api, 'addChildTaskComment')
      .mockResolvedValueOnce({
        id: 'c-2',
        targetType: 'task',
        targetId: 't-chat',
        authorRole: 'child',
        kind: 'reply',
        content: '谢谢爸爸妈妈！',
        createdAt: '2026-12-25T16:06:00+08:00',
      })
      .mockResolvedValueOnce({
        id: 'c-3',
        targetType: 'task',
        targetId: 't-chat',
        authorRole: 'child',
        kind: 'reply',
        content: '明天也会认真写',
        createdAt: '2026-12-25T16:07:00+08:00',
      });

    renderChildApp();
    const card = await screen.findByTestId('task-card-t-chat');
    expect(within(card).getByText('今天字写得很工整，赞！')).toBeInTheDocument();

    // Open reply panel and tap quick-reply chip
    fireEvent.click(within(card).getByRole('button', { name: '回复' }));
    fireEvent.click(within(card).getByRole('button', { name: '谢谢爸爸妈妈！' }));

    await waitFor(() => {
      expect(replySpy).toHaveBeenCalledWith('t-chat', '谢谢爸爸妈妈！');
    });
    expect(
      await within(card).findByText('谢谢爸爸妈妈！', { selector: 'p' }),
    ).toBeInTheDocument();

    // Type custom reply
    fireEvent.change(within(card).getByPlaceholderText(/写一句回复/), {
      target: { value: '明天也会认真写' },
    });
    fireEvent.click(within(card).getByRole('button', { name: '发送' }));
    await waitFor(() => {
      expect(replySpy).toHaveBeenCalledWith('t-chat', '明天也会认真写');
    });

    // WS comment_added from child must NOT show toast to child
    act(() => {
      emitWsEvent({
        type: 'comment_added',
        timestamp: '2026-12-25T16:08:00+08:00',
        taskId: 't-chat',
        message: '孩子回复了「数学同步练习」：我自己的回复',
        payload: {
          targetType: 'task',
          targetId: 't-chat',
          comment: {
            id: 'c-self',
            targetType: 'task',
            targetId: 't-chat',
            authorRole: 'child',
            kind: 'reply',
            content: '我自己的回复',
            createdAt: '2026-12-25T16:08:00+08:00',
          },
        },
      });
    });
    expect(screen.queryByText('孩子回复了「数学同步练习」：我自己的回复')).not.toBeInTheDocument();

    // WS comment_added from parent MUST show warm toast to child
    act(() => {
      emitWsEvent({
        type: 'comment_added',
        timestamp: '2026-12-25T16:09:00+08:00',
        taskId: 't-chat',
        message: '家长回复了「数学同步练习」：继续加油哦！',
        payload: {
          targetType: 'task',
          targetId: 't-chat',
          comment: {
            id: 'c-parent',
            targetType: 'task',
            targetId: 't-chat',
            authorRole: 'parent',
            kind: 'reply',
            content: '继续加油哦！',
            createdAt: '2026-12-25T16:09:00+08:00',
          },
        },
      });
    });
    expect(
      await screen.findByText('家长回复了「数学同步练习」：继续加油哦！'),
    ).toBeInTheDocument();
  });

  it('renders parent task attachments (image, audio, video, document) on child task cards and opens image in PhotoLightbox', async () => {
    const taskWithAttachments = makeTask({
      id: 't-att',
      title: '完成英语听读练习',
      attachments: [
        {
          id: 'a-img',
          url: '/uploads/teacher-shot.jpg',
          kind: 'image',
          name: '老师要求截图.jpg',
          mimeType: 'image/jpeg',
          sizeBytes: 51200,
        },
        {
          id: 'a-audio',
          url: '/uploads/unit3.mp3',
          kind: 'audio',
          name: 'Unit3听力.mp3',
          mimeType: 'audio/mpeg',
          sizeBytes: 102400,
        },
        {
          id: 'a-video',
          url: '/uploads/demo.mp4',
          kind: 'video',
          name: '示范视频.mp4',
          mimeType: 'video/mp4',
          sizeBytes: 512000,
        },
        {
          id: 'a-doc',
          url: '/uploads/worksheet.pdf',
          kind: 'document',
          name: '练习题.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 81920,
        },
      ],
    });

    vi.spyOn(api, 'getTodayTasks').mockResolvedValue({
      date: '2026-12-25',
      tasks: [taskWithAttachments],
      reworkTasks: [],
    });
    vi.spyOn(api, 'getWishes').mockResolvedValue({
      wishes: [],
      pinnedWish: null,
      wishPoints: 10,
    });
    vi.spyOn(api, 'getBeadWallet').mockResolvedValue(makeCanvasState().wallet);

    renderChildApp();
    const card = await screen.findByTestId('task-card-t-att');

    expect(within(card).getByText('练习题.pdf')).toBeInTheDocument();
    expect(card.querySelector('audio[src="/uploads/unit3.mp3"]')).toBeTruthy();
    const videoEl = card.querySelector('video[src="/uploads/demo.mp4"]') as HTMLVideoElement | null;
    expect(videoEl).toBeTruthy();
    expect(videoEl?.playsInline).toBe(true);

    // Clicking attachment image opens PhotoLightbox
    fireEvent.click(within(card).getByRole('button', { name: /放大查看 老师要求截图\.jpg/ }));
    expect(screen.getByRole('dialog', { name: '照片放大查看' })).toBeInTheDocument();
  });
});
