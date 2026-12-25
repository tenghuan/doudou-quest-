import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { BeadCanvasPage } from './child/beads/BeadCanvasPage';
import { ChildLayout } from './child/ChildLayout';
import { FocusModePage } from './child/focus/FocusModePage';
import { TodayPlanPage } from './child/TodayPlanPage';
import { ChildWishlistPage } from './child/wishes/ChildWishlistPage';
import { LiveDashboardPage } from './parent/LiveDashboardPage';
import { ParentAuthGate } from './parent/ParentAuthGate';
import { ParentLayout } from './parent/ParentLayout';
import { ParentWishPage } from './parent/ParentWishPage';
import { ReviewQueuePage } from './parent/ReviewQueuePage';
import { TaskManagePage } from './parent/TaskManagePage';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/child" replace />} />
        <Route path="/child" element={<ChildLayout />}>
          <Route index element={<TodayPlanPage />} />
          <Route path="focus/:taskId" element={<FocusModePage />} />
          <Route path="beads" element={<BeadCanvasPage />} />
          <Route path="wishes" element={<ChildWishlistPage />} />
        </Route>
        <Route path="/parent" element={<ParentAuthGate />}>
          <Route element={<ParentLayout />}>
            <Route index element={<LiveDashboardPage />} />
            <Route path="review" element={<ReviewQueuePage />} />
            <Route path="tasks" element={<TaskManagePage />} />
            <Route path="wishes" element={<ParentWishPage />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/child" replace />} />
      </Routes>
    </BrowserRouter>
  );
}
