import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import type { FocusSessionDTO, RealtimeEvent, TaskInstanceDTO } from '@doudou/shared';
import { api, ApiError, type FocusStatusResponse, type SubmitTaskResponse } from '../../lib/api';
import { ChildLayout } from '../ChildLayout';
import { FocusModePage } from './FocusModePage';

const wsAnyHandlers = new Set<(event: RealtimeEvent) => void>();
const mockWsClose = vi.fn();

vi.mock('../../lib/wsClient', () => ({
  createWsClient: vi.fn(() => ({
    on: () => () => {},
    onAny: (handler: (event: RealtimeEvent) => void) => {
      wsAnyHandlers.add(handler);
      return () => wsAnyHandlers.delete(handler);
    },
    onStateChange: () => () => {},
    getState: () => 'open',
    close: mockWsClose,
  })),
}));

function emitWsEvent(event: RealtimeEvent) {
  wsAnyHandlers.forEach((fn) => fn(event));
}

const mockReleaseWakeLock = vi.fn(() => Promise.resolve());
const mockAcquireWakeLock = vi.fn(() => Promise.resolve(mockReleaseWakeLock));

vi.mock('../../lib/pwaSupport', () => ({
  acquireWakeLock: () => mockAcquireWakeLock(),
  getPwaCapabilities: () => ({
    isSecureContext: false,
    canPush: false,
    canWakeLock: true,
    isStandalone: false,
    statusHint: '当前为测试模式',
  }),
  subscribeChildPush: vi.fn(),
}));

const mockCompressImage = vi.fn(async (file: File) => new Blob([file], { type: 'image/jpeg' }));

vi.mock('../../lib/imageCompress', () => ({
  compressImage: (file: File) => mockCompressImage(file),
}));

function setVisibilityState(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
}

function makeTask(overrides: Partial<TaskInstanceDTO> = {}): TaskInstanceDTO {
  return {
    id: 'task-1',
    templateId: 'tpl-1',
    scheduledDate: '2026-12-25',
    title: '数学同步练习',
    verificationType: 'quality_review',
    focusMode: 'desktop_companion',
    timingSemantic: 'deliverable',
    estimatedMinutes: 20,
    baseBeads: 4,
    graceMinutes: 10,
    plannedStartAt: '2026-12-25T16:30:00+08:00',
    latestDeadlineAt: '2026-12-25T20:00:00+08:00',
    sortOrder: 0,
    status: 'focusing',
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

function makeSession(overrides: Partial<FocusSessionDTO> = {}): FocusSessionDTO {
  return {
    id: 'sess-1',
    taskId: 'task-1',
    startedAt: '2026-12-25T16:30:00+08:00',
    endedAt: null,
    pausedAt: null,
    accumulatedSeconds: 0,
    interruptedCount: 0,
    ...overrides,
  };
}

function makeFocusStatus(overrides: Partial<FocusStatusResponse> = {}): FocusStatusResponse {
  const task = overrides.task ?? makeTask();
  return {
    task,
    session: overrides.session !== undefined ? overrides.session : makeSession({ taskId: task.id }),
    elapsedSeconds: 60,
    canSubmit: true,
    previewReward: { baseBeads: task.baseBeads, rareBeads: 3, wishPoints: task.baseBeads + 6 },
    ...overrides,
  };
}

function makeSubmitResponse(overrides: Partial<SubmitTaskResponse> = {}): SubmitTaskResponse {
  return {
    task: makeTask({ status: 'submitted_precredited' }),
    reward: { baseBeads: 4, rareBeads: 3, wishPoints: 10 },
    idempotent: false,
    wallet: {
      totalBaseBeadsEarned: 14,
      totalRareBeadsEarned: 6,
      placedBaseBeads: 2,
      placedRareBeads: 0,
      availableBaseBeads: 12,
      availableRareBeads: 6,
      totalWishPointsEarned: 26,
      spentWishPoints: 0,
      rolledBackWishPoints: 0,
      wishPointsBalance: 26,
    },
    ...overrides,
  };
}

function renderFocusPage(taskId = 'task-1') {
  return render(
    <MemoryRouter initialEntries={[`/child/focus/${taskId}`]}>
      <Routes>
        <Route path="/child" element={<div data-testid="today-page">今日计划页</div>} />
        <Route path="/child/beads" element={<div data-testid="beads-page">拼豆画板页</div>} />
        <Route path="/child/focus/:taskId" element={<FocusModePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function renderFocusPageInLayout(taskId = 'task-1') {
  return render(
    <MemoryRouter initialEntries={[`/child/focus/${taskId}`]}>
      <Routes>
        <Route path="/child" element={<ChildLayout />}>
          <Route index element={<div data-testid="today-page">今日计划页</div>} />
          <Route path="beads" element={<div data-testid="beads-page">拼豆画板页</div>} />
          <Route path="focus/:taskId" element={<FocusModePage />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('FocusModePage & useFocusGuard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date('2026-12-25T16:31:00+08:00'));
    setVisibilityState('visible');
    wsAnyHandlers.clear();
    mockWsClose.mockClear();
    mockReleaseWakeLock.mockClear();
    mockAcquireWakeLock.mockClear();
    mockCompressImage.mockClear();
  });

  afterEach(() => {
    cleanup();
    setVisibilityState('visible');
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('desktop_companion: ignores <15s visibility hidden and calls reportFocusLeave once when hidden >15s', async () => {
    const focusingTask = makeTask({
      id: 'task-desk',
      focusMode: 'desktop_companion',
      status: 'focusing',
    });
    const pausedTask = {
      ...focusingTask,
      status: 'focus_paused' as const,
      unbrokenFocus: false,
    };

    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task: focusingTask,
        elapsedSeconds: 120,
      }),
    );
    const leaveSpy = vi.spyOn(api, 'reportFocusLeave').mockResolvedValue(
      makeFocusStatus({
        task: pausedTask,
        session: makeSession({ taskId: 'task-desk', pausedAt: '2026-12-25T16:31:16+08:00', interruptedCount: 1 }),
        elapsedSeconds: 120,
        previewReward: { baseBeads: 4, rareBeads: 2, wishPoints: 8 },
      }),
    );
    const resumeSpy = vi.spyOn(api, 'resumeFocus').mockResolvedValue(
      makeFocusStatus({
        task: { ...pausedTask, status: 'focusing' },
        session: makeSession({ taskId: 'task-desk', interruptedCount: 1 }),
        elapsedSeconds: 120,
      }),
    );

    const { unmount } = renderFocusPage('task-desk');
    await screen.findByText('数学同步练习');

    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    // Hide for 10s (<15s) -> return -> no reportFocusLeave call
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(10_000);
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(leaveSpy).not.toHaveBeenCalled();

    // Hide for exactly 15s (<=15s) -> return -> still no reportFocusLeave call
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(15_000);
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(leaveSpy).not.toHaveBeenCalled();

    // Hide for >15s -> triggers reportFocusLeave ONCE even after returning visible
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(16_000);
    });

    await waitFor(() => {
      expect(leaveSpy).toHaveBeenCalledTimes(1);
    });
    expect(leaveSpy.mock.calls[0]?.[0]).toBe('task-desk');
    expect(leaveSpy.mock.calls[0]?.[1]).toBeGreaterThan(15);

    // Returning visible after timer already reported must not duplicate the API call
    act(() => {
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(leaveSpy).toHaveBeenCalledTimes(1);

    // Calm paused banner & resume button
    expect(
      await screen.findByText('刚刚离开了专注页，本轮零中断闪光豆已取消，但基础拼豆仍在'),
    ).toBeInTheDocument();
    expect(mockReleaseWakeLock).toHaveBeenCalled();

    // Initial mount (1) + re-acquired after 10s return (2) + re-acquired after 15s return (3) + resume (4)
    fireEvent.click(screen.getByRole('button', { name: '继续专注' }));
    await waitFor(() => {
      expect(resumeSpy).toHaveBeenCalledWith('task-desk');
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(4);
    });

    unmount();
    await waitFor(() => {
      expect(mockReleaseWakeLock).toHaveBeenCalledTimes(4);
    });
  });

  it('offscreen_timer: displays background-app friendly guidance and does not call reportFocusLeave when page hides', async () => {
    const offscreenTask = makeTask({
      id: 'task-off',
      title: '跳绳 1000 个',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 15,
      status: 'focusing',
    });

    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task: offscreenTask,
        elapsedSeconds: 30,
        canSubmit: false,
      }),
    );
    const leaveSpy = vi.spyOn(api, 'reportFocusLeave');

    renderFocusPage('task-off');
    expect(await screen.findByText('跳绳 1000 个')).toBeInTheDocument();
    expect(screen.getByText(/可切去其他 App 完成或锁屏锻炼/)).toBeInTheDocument();
    expect(mockAcquireWakeLock).not.toHaveBeenCalled();

    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(60_000);
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(leaveSpy).not.toHaveBeenCalled();
  });

  it('deliverable task enables "写完了去拍照提交" immediately; duration_target disables submit until within 60s of goal', async () => {
    const deliverableTask = makeTask({
      id: 'task-deliv',
      timingSemantic: 'deliverable',
      estimatedMinutes: 20,
      status: 'focusing',
    });
    const getStatusSpy = vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task: deliverableTask,
        elapsedSeconds: 5,
        canSubmit: true,
      }),
    );

    const { unmount } = renderFocusPage('task-deliv');
    const delivBtn = await screen.findByRole('button', { name: '写完了去拍照提交' });
    expect(delivBtn).toBeEnabled();
    unmount();

    // Now test duration_target with 15 min goal -> unlocks at 14:00 (840s)
    const durationTask = makeTask({
      id: 'task-dur',
      title: '英语听力 15 分钟',
      focusMode: 'offscreen_timer',
      timingSemantic: 'duration_target',
      estimatedMinutes: 15,
      status: 'focusing',
    });
    getStatusSpy.mockResolvedValue(
      makeFocusStatus({
        task: durationTask,
        elapsedSeconds: 838, // 2 seconds before unlock threshold (840s)
        canSubmit: false,
      }),
    );

    renderFocusPage('task-dur');
    await screen.findByText('英语听力 15 分钟');

    const lockedSubmit = screen.getByRole('button', { name: /还差.*可打卡/ });
    expect(lockedSubmit).toBeDisabled();

    // Advance 2s to reach 840s (within 60s of 900s goal) -> unlocks!
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    const unlockedSubmit = screen.getByRole('button', { name: '时间到了，去打卡' });
    expect(unlockedSubmit).toBeEnabled();
  });

  it('switches to overtime count-up display cleanly when elapsedSeconds exceeds estimatedMinutes', async () => {
    const task = makeTask({
      id: 'task-overtime',
      estimatedMinutes: 10,
      status: 'focusing',
    });
    // 10m + 3m12s = 792s
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task,
        elapsedSeconds: 792,
        canSubmit: true,
      }),
    );

    renderFocusPage('task-overtime');
    expect(await screen.findByText('已超预计时长 +03:12，继续保持专注')).toBeInTheDocument();
  });

  it('shows immediate bead-drop reward celebration and link to Perler bead canvas upon photo submission', async () => {
    const task = makeTask({
      id: 'task-submit',
      title: '语文阅读理解',
      verificationType: 'quality_review',
      focusMode: 'desktop_companion',
      timingSemantic: 'deliverable',
      status: 'focusing',
    });

    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task,
        elapsedSeconds: 300,
        canSubmit: true,
      }),
    );
    const uploadSpy = vi.spyOn(api, 'uploadImage').mockResolvedValue({
      imageUrl: '/uploads/homework-1.jpg',
    });
    const submitSpy = vi.spyOn(api, 'submitTask').mockResolvedValue(
      makeSubmitResponse({
        task: { ...task, status: 'submitted_precredited', submittedImageUrl: '/uploads/homework-1.jpg' },
        reward: { baseBeads: 4, rareBeads: 3, wishPoints: 10 },
      }),
    );
    const leaveSpy = vi.spyOn(api, 'reportFocusLeave');

    renderFocusPage('task-submit');
    fireEvent.click(await screen.findByRole('button', { name: '写完了去拍照提交' }));

    const dialog = screen.getByRole('dialog');
    // Photo required for quality_review
    expect(screen.getByRole('button', { name: '提交打卡领拼豆' })).toBeDisabled();

    // While modal is open (e.g. taking camera photo on iPadOS), hiding page should NOT penalize focus
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(20_000);
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(leaveSpy).not.toHaveBeenCalled();

    const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
    expect(fileInput).toBeTruthy();
    const photo = new File(['fake-bytes'], 'homework.png', { type: 'image/png' });
    fireEvent.change(fileInput, { target: { files: [photo] } });

    await waitFor(() => {
      expect(mockCompressImage).toHaveBeenCalledWith(photo);
      expect(uploadSpy).toHaveBeenCalled();
    });

    const noteInput = screen.getByPlaceholderText(/一句话/);
    fireEvent.change(noteInput, { target: { value: '全部认真完成啦！' } });

    const submitBtn = screen.getByRole('button', { name: '提交打卡领拼豆' });
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn); // Guard double-click

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledTimes(1);
    });
    expect(submitSpy).toHaveBeenCalledWith('task-submit', {
      imageUrls: ['/uploads/homework-1.jpg'],
      note: '全部认真完成啦！',
    });

    // Celebration card with exact reward counts and links
    expect(await screen.findByText(/基础拼豆/)).toBeInTheDocument();
    expect(screen.getByText('4')).toBeInTheDocument();
    expect(screen.getByText(/稀有闪光豆/)).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    expect(screen.getByText(/\+10/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '去拼豆画板填豆 →' })).toHaveAttribute(
      'href',
      '/child/beads',
    );
    expect(screen.getByRole('link', { name: '回今日计划' })).toHaveAttribute('href', '/child');
  });

  it('rework_required shows reworkReason and direct replacement upload without forcing focus timer', async () => {
    const reworkTask = makeTask({
      id: 'task-rework',
      title: '数学口算订正',
      verificationType: 'quality_review',
      status: 'rework_required',
      reworkReason: '第 5 题步骤拍模糊了，请补拍一张清晰的～',
      submittedImageUrl: '/uploads/old.jpg',
    });

    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task: reworkTask,
        session: null,
        elapsedSeconds: 0,
        canSubmit: true,
      }),
    );
    vi.spyOn(api, 'uploadImage').mockResolvedValue({ imageUrl: '/uploads/new.jpg' });
    vi.spyOn(api, 'submitTask').mockResolvedValue(
      makeSubmitResponse({
        task: { ...reworkTask, status: 'submitted_precredited', submittedImageUrl: '/uploads/new.jpg' },
        reward: { baseBeads: 0, rareBeads: 0, wishPoints: 0 },
        isResubmission: true,
      }),
    );

    renderFocusPage('task-rework');
    expect(await screen.findByText('第 5 题步骤拍模糊了，请补拍一张清晰的～')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '开始专注' })).not.toBeInTheDocument();
    expect(mockAcquireWakeLock).not.toHaveBeenCalled();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    const replacement = new File(['new-bytes'], 'clear.jpg', { type: 'image/jpeg' });
    fireEvent.change(fileInput, { target: { files: [replacement] } });

    const resubmitBtn = await screen.findByRole('button', { name: '重新提交补充照片' });
    await waitFor(() => {
      expect(resubmitBtn).toBeEnabled();
    });
    fireEvent.click(resubmitBtn);

    expect(await screen.findByText('已补交，等待家长验收恢复心愿分')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '回今日计划' })).toHaveAttribute('href', '/child');
  });

  it('screen_time_screenshot shows direct 3-step upload flow without forcing focus countdown', async () => {
    const ssTask = makeTask({
      id: 'task-ss',
      title: '晚间屏幕使用时间截图',
      verificationType: 'screen_time_screenshot',
      focusMode: 'offscreen_timer',
      timingSemantic: 'deliverable',
      status: 'pending',
    });

    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task: ssTask,
        session: null,
        elapsedSeconds: 0,
        canSubmit: true,
      }),
    );
    vi.spyOn(api, 'uploadImage').mockResolvedValue({ imageUrl: '/uploads/ss.jpg' });
    vi.spyOn(api, 'submitTask').mockResolvedValue(
      makeSubmitResponse({
        task: { ...ssTask, status: 'submitted_precredited' },
        reward: { baseBeads: 2, rareBeads: 2, wishPoints: 6 },
      }),
    );

    renderFocusPage('task-ss');
    expect(await screen.findByText('晚间屏幕使用时间截图打卡')).toBeInTheDocument();
    expect(screen.getByText('点击「屏幕使用时间」')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '开始专注' })).not.toBeInTheDocument();
    expect(mockAcquireWakeLock).not.toHaveBeenCalled();

    const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
    fireEvent.change(fileInput, {
      target: { files: [new File(['img'], 'screen.png', { type: 'image/png' })] },
    });

    const submitBtn = screen.getByRole('button', { name: '提交截图打卡' });
    await waitFor(() => {
      expect(submitBtn).toBeEnabled();
    });
    fireEvent.click(submitBtn);

    expect(await screen.findByRole('link', { name: '去拼豆画板填豆 →' })).toHaveAttribute(
      'href',
      '/child/beads',
    );
  });

  it('desktop_companion: reports leave on return if setTimeout was throttled past 15s', async () => {
    const task = makeTask({ id: 'task-throttle', focusMode: 'desktop_companion', status: 'focusing' });
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(makeFocusStatus({ task, elapsedSeconds: 10 }));
    const leaveSpy = vi.spyOn(api, 'reportFocusLeave').mockResolvedValue(
      makeFocusStatus({
        task: { ...task, status: 'focus_paused', unbrokenFocus: false },
        elapsedSeconds: 10,
      }),
    );

    renderFocusPage('task-throttle');
    await screen.findByText('数学同步练习');
    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    // Simulate OS throttling timer while clock advances by 25s
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.setSystemTime(new Date('2026-12-25T16:31:25+08:00'));
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(leaveSpy).toHaveBeenCalledWith('task-throttle', 25);
    });
  });

  it('desktop_companion: re-acquires Screen Wake Lock when returning visible within <=15s', async () => {
    const task = makeTask({
      id: 'task-wakelock',
      focusMode: 'desktop_companion',
      status: 'focusing',
    });
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({ task, elapsedSeconds: 30 }),
    );
    const leaveSpy = vi.spyOn(api, 'reportFocusLeave');

    const { unmount } = renderFocusPage('task-wakelock');
    await screen.findByText('数学同步练习');
    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    // Simulate hiding for 10s (<=15s) and returning visible: wake lock must be re-acquired
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(10_000);
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(2);
    });
    expect(leaveSpy).not.toHaveBeenCalled();

    unmount();
    await waitFor(() => {
      expect(mockReleaseWakeLock).toHaveBeenCalledTimes(2);
    });
  });

  it('desktop_companion: retries a failed background reportFocusLeave once on returning visible', async () => {
    const task = makeTask({
      id: 'task-retry',
      focusMode: 'desktop_companion',
      status: 'focusing',
    });
    const pausedTask = {
      ...task,
      status: 'focus_paused' as const,
      unbrokenFocus: false,
    };
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({ task, elapsedSeconds: 40 }),
    );
    const leaveSpy = vi
      .spyOn(api, 'reportFocusLeave')
      .mockRejectedValueOnce(new Error('network suspended'))
      .mockResolvedValueOnce(
        makeFocusStatus({
          task: pausedTask,
          session: makeSession({
            taskId: 'task-retry',
            pausedAt: '2026-12-25T16:31:22+08:00',
            interruptedCount: 1,
          }),
          elapsedSeconds: 40,
        }),
      );

    renderFocusPage('task-retry');
    await screen.findByText('数学同步练习');
    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    // Background 15s timer fires and fails while hidden
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(16_000);
    });
    await waitFor(() => {
      expect(leaveSpy).toHaveBeenCalledTimes(1);
    });

    // Returning visible retries once and invokes onInterrupted -> calm paused banner
    act(() => {
      vi.advanceTimersByTime(6_000);
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => {
      expect(leaveSpy).toHaveBeenCalledTimes(2);
    });
    expect(leaveSpy.mock.calls[1]?.[0]).toBe('task-retry');
    expect(leaveSpy.mock.calls[1]?.[1]).toBeGreaterThanOrEqual(22);
    expect(
      await screen.findByText('刚刚离开了专注页，本轮零中断闪光豆已取消，但基础拼豆仍在'),
    ).toBeInTheDocument();
  });

  it('desktop_companion: bounds failed background reportFocusLeave to at most one retry per episode', async () => {
    const task = makeTask({
      id: 'task-retry-cap',
      focusMode: 'desktop_companion',
      status: 'focusing',
    });
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({ task, elapsedSeconds: 40 }),
    );
    const leaveSpy = vi
      .spyOn(api, 'reportFocusLeave')
      .mockRejectedValue(new Error('offline'));

    renderFocusPage('task-retry-cap');
    await screen.findByText('数学同步练习');
    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(16_000);
    });
    await waitFor(() => {
      expect(leaveSpy).toHaveBeenCalledTimes(1);
    });

    // First return triggers the single allowed retry
    act(() => {
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitFor(() => {
      expect(leaveSpy).toHaveBeenCalledTimes(2);
    });

    // Subsequent hide/return in the same failed episode must not trigger a retry storm
    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      vi.advanceTimersByTime(5_000);
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(leaveSpy).toHaveBeenCalledTimes(2);
  });

  it('pending start card calls startFocus; habit_checkin accepts note-only submit without photo', async () => {
    const pendingTask = makeTask({
      id: 'task-habit',
      title: '睡前拉伸 5 分钟',
      verificationType: 'habit_checkin',
      focusMode: 'offscreen_timer',
      timingSemantic: 'deliverable',
      estimatedMinutes: 5,
      baseBeads: 2,
      status: 'pending',
    });

    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({
        task: pendingTask,
        session: null,
        elapsedSeconds: 0,
        canSubmit: false,
      }),
    );
    const startSpy = vi.spyOn(api, 'startFocus').mockResolvedValue(
      makeFocusStatus({
        task: { ...pendingTask, status: 'focusing' },
        elapsedSeconds: 0,
        canSubmit: true,
      }),
    );
    const submitSpy = vi.spyOn(api, 'submitTask').mockResolvedValue(
      makeSubmitResponse({
        task: { ...pendingTask, status: 'completed' },
        reward: { baseBeads: 2, rareBeads: 3, wishPoints: 8 },
      }),
    );

    renderFocusPage('task-habit');
    fireEvent.click(await screen.findByRole('button', { name: '开始专注' }));
    await waitFor(() => {
      expect(startSpy).toHaveBeenCalledWith('task-habit');
    });

    fireEvent.click(await screen.findByRole('button', { name: '写完了去拍照提交' }));
    const submitBtn = screen.getByRole('button', { name: '提交打卡领拼豆' });
    expect(submitBtn).toBeDisabled();

    fireEvent.change(screen.getByPlaceholderText(/一句话/), {
      target: { value: '拉伸完好舒服' },
    });
    expect(submitBtn).toBeEnabled();
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(submitSpy).toHaveBeenCalledWith('task-habit', { note: '拉伸完好舒服' });
    });
    expect(await screen.findByText('豆豆叮咚落袋啦！')).toBeInTheDocument();
  });

  it('exits focus view and releases Wake Lock immediately on WS task_force_stopped or task_withdrawn for current task', async () => {
    const focusingTask = makeTask({
      id: 'task-live-stop',
      title: '英语背诵',
      focusMode: 'desktop_companion',
      status: 'focusing',
    });
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({ task: focusingTask, elapsedSeconds: 90 }),
    );

    const { unmount } = renderFocusPageInLayout('task-live-stop');
    expect(await screen.findByText('英语背诵')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    // Event for another task must NOT eject this focus page
    act(() => {
      emitWsEvent({
        type: 'task_force_stopped',
        timestamp: '2026-12-25T16:32:00+08:00',
        taskId: 'other-task',
        message: '其他任务已停止',
      });
    });
    expect(screen.queryByTestId('today-page')).not.toBeInTheDocument();
    expect(mockReleaseWakeLock).not.toHaveBeenCalled();

    // Event for THIS task must release Wake Lock, navigate back to /child, and show calm toast
    act(() => {
      emitWsEvent({
        type: 'task_force_stopped',
        timestamp: '2026-12-25T16:32:05+08:00',
        taskId: 'task-live-stop',
        message: '家长已停止本次专注，稍后可重新开始',
      });
    });

    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    expect(screen.getByText('家长已停止本次专注，稍后可重新开始')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockReleaseWakeLock).toHaveBeenCalledTimes(1);
    });
    unmount();

    // Also verify task_withdrawn ejects cleanly
    mockAcquireWakeLock.mockClear();
    mockReleaseWakeLock.mockClear();
    const withdrawnTask = makeTask({
      id: 'task-live-withdraw',
      title: '临时加练',
      focusMode: 'desktop_companion',
      status: 'focusing',
    });
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({ task: withdrawnTask, elapsedSeconds: 45 }),
    );

    renderFocusPageInLayout('task-live-withdraw');
    expect(await screen.findByText('临时加练')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      emitWsEvent({
        type: 'task_withdrawn',
        timestamp: '2026-12-25T16:33:00+08:00',
        taskId: 'task-live-withdraw',
        message: '家长已撤回任务「临时加练」',
      });
    });

    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    expect(screen.getByText('家长已撤回任务「临时加练」')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockReleaseWakeLock).toHaveBeenCalledTimes(1);
    });
  });

  it('SubmitCheckinModal supports multi-photo/screenshot upload, caps at 6 with warning, removes individual photo cleanly, and submits imageUrls', async () => {
    const task = makeTask({
      id: 'task-multi',
      title: '数学单元练习（多页）',
      verificationType: 'quality_review',
      focusMode: 'offscreen_timer',
      timingSemantic: 'deliverable',
      status: 'focusing',
    });

    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({ task, elapsedSeconds: 180, canSubmit: true }),
    );

    let seq = 0;
    const uploadSpy = vi.spyOn(api, 'uploadImage').mockImplementation(async () => {
      seq += 1;
      return { imageUrl: `/uploads/page-${seq}.jpg` };
    });
    const submitSpy = vi.spyOn(api, 'submitTask').mockResolvedValue(
      makeSubmitResponse({
        task: {
          ...task,
          status: 'submitted_precredited',
          submittedImageUrl: '/uploads/page-1.jpg',
          submittedImageUrls: [
            '/uploads/page-1.jpg',
            '/uploads/page-3.jpg',
            '/uploads/page-4.jpg',
            '/uploads/page-5.jpg',
            '/uploads/page-6.jpg',
          ],
        },
      }),
    );

    let blobCounter = 0;
    const origCreateObjectUrl = URL.createObjectURL;
    const origRevokeObjectUrl = URL.revokeObjectURL;
    const createUrlSpy = vi.fn(() => `blob:preview-${++blobCounter}`);
    const revokeUrlSpy = vi.fn();
    URL.createObjectURL = createUrlSpy;
    URL.revokeObjectURL = revokeUrlSpy;

    try {
      renderFocusPage('task-multi');
      fireEvent.click(await screen.findByRole('button', { name: '写完了去拍照提交' }));

      const dialog = screen.getByRole('dialog');
      expect(dialog).toHaveTextContent('拍照 / 选择相册截图');

      const fileInput = dialog.querySelector('input[type="file"]') as HTMLInputElement;
      expect(fileInput).toBeTruthy();
      expect(fileInput.multiple).toBe(true);

      // Batch 1: select 4 images
      const batch1 = [1, 2, 3, 4].map(
        (n) => new File([`img-${n}`], `page-${n}.png`, { type: 'image/png' }),
      );
      fireEvent.change(fileInput, { target: { files: batch1 } });

      await waitFor(() => {
        expect(uploadSpy).toHaveBeenCalledTimes(4);
      });
      expect(screen.getByText(/4\s*\/\s*6/)).toBeInTheDocument();

      // Batch 2: try to append 3 more -> only 2 accepted (total capped at 6) + warning shown
      const batch2 = [5, 6, 7].map(
        (n) => new File([`img-${n}`], `page-${n}.png`, { type: 'image/png' }),
      );
      fireEvent.change(fileInput, { target: { files: batch2 } });

      await waitFor(() => {
        expect(uploadSpy).toHaveBeenCalledTimes(6);
      });
      expect(within(dialog).getByRole('status')).toHaveTextContent(
        '最多只能上传 6 张照片/截图，已自动保留前 6 张',
      );
      expect(screen.getByText(/6\s*\/\s*6/)).toBeInTheDocument();

      // Remove the 2nd image -> blob URL revoked, count drops to 5
      const removeButtons = screen.getAllByRole('button', { name: /移除第 \d+ 张图片/ });
      expect(removeButtons).toHaveLength(6);
      fireEvent.click(removeButtons[1]!);

      expect(revokeUrlSpy).toHaveBeenCalledWith('blob:preview-2');
      expect(screen.getByText(/5\s*\/\s*6/)).toBeInTheDocument();

      // Submit sends remaining 5 imageUrls in order
      const submitBtn = screen.getByRole('button', { name: '提交打卡领拼豆' });
      expect(submitBtn).toBeEnabled();
      fireEvent.click(submitBtn);

      await waitFor(() => {
        expect(submitSpy).toHaveBeenCalledWith('task-multi', {
          imageUrls: [
            '/uploads/page-1.jpg',
            '/uploads/page-3.jpg',
            '/uploads/page-4.jpg',
            '/uploads/page-5.jpg',
            '/uploads/page-6.jpg',
          ],
        });
      });
      expect(createUrlSpy).toHaveBeenCalledTimes(6);
    } finally {
      URL.createObjectURL = origCreateObjectUrl;
      URL.revokeObjectURL = origRevokeObjectUrl;
    }
  });

  it('re-syncs task status on visibilitychange visible and WS state_snapshot, exiting to /child when force-stopped or withdrawn while backgrounded', async () => {
    // Part A: offscreen_timer task force-stopped while child used another iPad app (missed WS event)
    const offscreenTask = makeTask({
      id: 'task-bg-stopped',
      title: '英语背单词 App',
      focusMode: 'offscreen_timer',
      status: 'focusing',
    });
    const getStatusSpy = vi
      .spyOn(api, 'getFocusStatus')
      .mockResolvedValueOnce(makeFocusStatus({ task: offscreenTask, elapsedSeconds: 120 }))
      .mockResolvedValueOnce(
        makeFocusStatus({
          task: { ...offscreenTask, status: 'pending' },
          session: null,
          elapsedSeconds: 0,
          canSubmit: false,
        }),
      );

    const { unmount } = renderFocusPageInLayout('task-bg-stopped');
    expect(await screen.findByText('英语背单词 App')).toBeInTheDocument();

    act(() => {
      setVisibilityState('hidden');
      document.dispatchEvent(new Event('visibilitychange'));
      setVisibilityState('visible');
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    expect(getStatusSpy).toHaveBeenCalledTimes(2);
    unmount();

    // Part B: WS reconnect emits state_snapshot after task was withdrawn while disconnected (404)
    mockAcquireWakeLock.mockClear();
    mockReleaseWakeLock.mockClear();
    const deskTask = makeTask({
      id: 'task-ws-reconn',
      title: '练字任务',
      focusMode: 'desktop_companion',
      status: 'focusing',
    });
    getStatusSpy
      .mockResolvedValueOnce(makeFocusStatus({ task: deskTask, elapsedSeconds: 60 }))
      .mockRejectedValueOnce(new ApiError(404, '任务不存在'));

    renderFocusPageInLayout('task-ws-reconn');
    expect(await screen.findByText('练字任务')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockAcquireWakeLock).toHaveBeenCalledTimes(1);
    });

    act(() => {
      emitWsEvent({
        type: 'state_snapshot',
        timestamp: '2026-12-25T16:35:00+08:00',
        payload: { state: 'idle', activeTask: null },
      });
    });

    expect(await screen.findByTestId('today-page')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockReleaseWakeLock).toHaveBeenCalledTimes(1);
    });
  });

  it('displays collapsible reference attachments on FocusModePage when task includes parent attachments', async () => {
    const taskWithAtt = makeTask({
      id: 'task-focus-att',
      title: '听力跟读练习',
      focusMode: 'offscreen_timer',
      status: 'focusing',
      attachments: [
        {
          id: 'fa-1',
          url: '/uploads/listen.mp3',
          kind: 'audio',
          name: '课文朗读.mp3',
          mimeType: 'audio/mpeg',
          sizeBytes: 64000,
        },
      ],
    });
    vi.spyOn(api, 'getFocusStatus').mockResolvedValue(
      makeFocusStatus({ task: taskWithAtt, elapsedSeconds: 30 }),
    );

    renderFocusPage('task-focus-att');
    const toggleBtn = await screen.findByRole('button', { name: /参考资料.*1/ });
    fireEvent.click(toggleBtn);
    expect(document.querySelector('audio[src="/uploads/listen.mp3"]')).toBeTruthy();
  });
});
