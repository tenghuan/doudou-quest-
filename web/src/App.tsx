import { BrowserRouter, Link, Navigate, Route, Routes, useParams } from 'react-router-dom';
import {
  CheckSquare,
  ClipboardCheck,
  Gift,
  HeartHandshake,
  LayoutDashboard,
  ListTodo,
  Sparkles,
  Timer,
} from 'lucide-react';
import { getPwaCapabilities } from './lib/pwaSupport';

function ChildShell({ title, description }: { title: string; description: string }) {
  const caps = getPwaCapabilities();

  return (
    <div className="min-h-screen px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-2xl space-y-5">
        <header className="flex items-center justify-between">
          <div>
            <p className="text-xs tracking-widest text-ink-muted">拼豆计划 · 孩子端</p>
            <h1 className="mt-1 text-2xl font-semibold text-ink">{title}</h1>
          </div>
          <Link
            to="/parent"
            className="rounded-full border border-line bg-paper px-3.5 py-1.5 text-xs text-ink-muted transition hover:bg-cream-deep"
          >
            家长端
          </Link>
        </header>

        <nav className="flex flex-wrap gap-2">
          <Link
            to="/child"
            className="inline-flex items-center gap-1.5 rounded-full bg-blush/70 px-3.5 py-1.5 text-sm text-ink"
          >
            <ListTodo className="h-4 w-4" />
            今日任务
          </Link>
          <Link
            to="/child/beads"
            className="inline-flex items-center gap-1.5 rounded-full bg-mint/70 px-3.5 py-1.5 text-sm text-ink"
          >
            <Sparkles className="h-4 w-4" />
            拼豆工作台
          </Link>
          <Link
            to="/child/wishes"
            className="inline-flex items-center gap-1.5 rounded-full bg-lavender/70 px-3.5 py-1.5 text-sm text-ink"
          >
            <Gift className="h-4 w-4" />
            心愿罐
          </Link>
        </nav>

        <main className="paper-card p-6 space-y-3">
          <p className="text-sm leading-relaxed text-ink-muted">{description}</p>
          <p className="rounded-xl bg-amber-soft/50 px-3.5 py-2.5 text-xs text-ink-muted">
            {caps.statusHint}
          </p>
        </main>
      </div>
    </div>
  );
}

function FocusPlaceholder() {
  const { taskId } = useParams();
  return (
    <ChildShell
      title="专注陪伴"
      description={`任务 #${taskId ?? ''} 的专注与缓冲计时页面占位（将在任务 7 中接入）。`}
    />
  );
}

function ParentShell({ title, description }: { title: string; description: string }) {
  return (
    <div className="min-h-screen px-4 py-6 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-5">
        <header className="flex items-center justify-between">
          <div>
            <p className="text-xs tracking-widest text-ink-muted">拼豆计划 · 家长端</p>
            <h1 className="mt-1 text-2xl font-semibold text-ink">{title}</h1>
          </div>
          <Link
            to="/child"
            className="rounded-full border border-line bg-paper px-3.5 py-1.5 text-xs text-ink-muted transition hover:bg-cream-deep"
          >
            返回孩子端
          </Link>
        </header>

        <nav className="flex flex-wrap gap-2">
          <Link
            to="/parent"
            className="inline-flex items-center gap-1.5 rounded-full bg-paper border border-line px-3.5 py-1.5 text-sm text-ink"
          >
            <LayoutDashboard className="h-4 w-4" />
            实时看板
          </Link>
          <Link
            to="/parent/review"
            className="inline-flex items-center gap-1.5 rounded-full bg-paper border border-line px-3.5 py-1.5 text-sm text-ink"
          >
            <ClipboardCheck className="h-4 w-4" />
            待验收
          </Link>
          <Link
            to="/parent/tasks"
            className="inline-flex items-center gap-1.5 rounded-full bg-paper border border-line px-3.5 py-1.5 text-sm text-ink"
          >
            <CheckSquare className="h-4 w-4" />
            任务管理
          </Link>
          <Link
            to="/parent/wishes"
            className="inline-flex items-center gap-1.5 rounded-full bg-paper border border-line px-3.5 py-1.5 text-sm text-ink"
          >
            <HeartHandshake className="h-4 w-4" />
            心愿审核
          </Link>
        </nav>

        <main className="paper-card flex items-start gap-3 p-6">
          <Timer className="mt-0.5 h-5 w-5 shrink-0 text-lavender-deep" />
          <p className="text-sm leading-relaxed text-ink-muted">{description}</p>
        </main>
      </div>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/child" replace />} />
        <Route
          path="/child"
          element={
            <ChildShell
              title="今日手账任务"
              description="孩子端主视图占位（将在任务 7 中接入今日任务、顺序调整与 3 分钟缓冲）。"
            />
          }
        />
        <Route path="/child/focus/:taskId" element={<FocusPlaceholder />} />
        <Route
          path="/child/beads"
          element={
            <ChildShell
              title="拼豆工作台"
              description="互动拼豆画板与画廊占位（将在任务 8 中接入）。"
            />
          }
        />
        <Route
          path="/child/wishes"
          element={
            <ChildShell
              title="心愿罐"
              description="许愿、置顶进度与兑换申请占位（将在任务 8 中接入）。"
            />
          }
        />
        <Route
          path="/parent"
          element={
            <ParentShell
              title="家长实时看板"
              description="WebSocket 实时状态与鼓励提醒占位（将在任务 9 中接入）。"
            />
          }
        />
        <Route
          path="/parent/review"
          element={
            <ParentShell
              title="待验收队列"
              description="拍照成果查看、通过赞赏与打回重做占位（将在任务 9 中接入）。"
            />
          }
        />
        <Route
          path="/parent/tasks"
          element={
            <ParentShell
              title="任务与模板管理"
              description="日常模板与临时任务管理占位（将在任务 10 中接入）。"
            />
          }
        />
        <Route
          path="/parent/wishes"
          element={
            <ParentShell
              title="心愿审核与兑换"
              description="心愿定价审核与兑现完成占位（将在任务 10 中接入）。"
            />
          }
        />
        <Route path="*" element={<Navigate to="/child" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
