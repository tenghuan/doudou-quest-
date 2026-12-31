import type http from 'node:http';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import type Database from 'better-sqlite3';
import { WebSocket, WebSocketServer } from 'ws';
import type { LiveStatusDTO, RealtimeEvent } from '@doudou/shared';
import type { PinAuth } from '../auth/pinAuth';
import type { FocusService } from '../focus/focusService';
import { getShanghaiDateStr, type TaskRow } from '../tasks/scheduleRules';
import { mapTaskRow } from '../tasks/taskService';

export interface WsHubDeps {
  db: Database.Database;
  pinAuth: PinAuth;
  focusService: FocusService;
  now?: () => Date;
}

export interface WsHub {
  attach(httpServer: http.Server): void;
  broadcast(event: RealtimeEvent): void;
  getLiveStatus(currentNow?: Date): LiveStatusDTO;
  close(): Promise<void>;
}

interface ClientEntry {
  role: 'child' | 'parent';
  socket: WebSocket;
}

interface CountRow {
  cnt: number;
}

export function createWsHub(deps: WsHubDeps): WsHub {
  const now = deps.now ?? (() => new Date());
  const clients = new Set<ClientEntry>();
  let wss: WebSocketServer | null = null;
  let attachedServer: http.Server | null = null;
  let upgradeHandler: ((req: IncomingMessage, socket: Duplex, head: Buffer) => void) | null = null;

  const selectActiveTaskStmt = deps.db.prepare(
    `SELECT * FROM task_instances
     WHERE status IN ('focusing', 'focus_paused', 'buffer_active')
     ORDER BY
       CASE status
         WHEN 'focusing' THEN 1
         WHEN 'focus_paused' THEN 2
         WHEN 'buffer_active' THEN 3
       END,
       updated_at DESC
     LIMIT 1`,
  );
  const selectTodayCountsStmt = deps.db.prepare(
    `SELECT
       COUNT(*) AS total,
       SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed
     FROM task_instances
     WHERE scheduled_date = ?`,
  );
  const selectPendingReviewCountStmt = deps.db.prepare(
    "SELECT COUNT(*) AS cnt FROM task_instances WHERE status = 'submitted_precredited'",
  );
  const selectReworkCountStmt = deps.db.prepare(
    "SELECT COUNT(*) AS cnt FROM task_instances WHERE status = 'rework_required'",
  );
  const selectPendingWishCountStmt = deps.db.prepare(
    "SELECT COUNT(*) AS cnt FROM wishes WHERE status = 'pending_review'",
  );
  const selectRedeemRequestCountStmt = deps.db.prepare(
    "SELECT COUNT(*) AS cnt FROM wishes WHERE status = 'redeem_requested'",
  );

  function getLiveStatus(currentNow: Date = now()): LiveStatusDTO {
    const today = getShanghaiDateStr(currentNow);
    const activeRow = selectActiveTaskStmt.get() as TaskRow | undefined;

    let state: LiveStatusDTO['state'] = 'idle';
    let activeTask: LiveStatusDTO['activeTask'] = null;
    let elapsedSeconds = 0;

    if (activeRow) {
      if (activeRow.status === 'focusing' || activeRow.status === 'focus_paused') {
        const focusStatus = deps.focusService.getFocusStatus(activeRow.id, currentNow);
        state = activeRow.status;
        activeTask = focusStatus.task;
        elapsedSeconds = focusStatus.elapsedSeconds;
      } else if (activeRow.status === 'buffer_active') {
        state = 'buffer_active';
        activeTask = mapTaskRow(activeRow);
        elapsedSeconds = 0;
      }
    }

    const todayCounts = selectTodayCountsStmt.get(today) as {
      total: number;
      completed: number | null;
    };
    const pendingReviewCount = (selectPendingReviewCountStmt.get() as CountRow).cnt;
    const reworkCount = (selectReworkCountStmt.get() as CountRow).cnt;
    const pendingWishCount = (selectPendingWishCountStmt.get() as CountRow).cnt;
    const redeemRequestCount = (selectRedeemRequestCountStmt.get() as CountRow).cnt;

    return {
      updatedAt: currentNow.toISOString(),
      state,
      activeTask,
      elapsedSeconds,
      pendingReviewCount,
      reworkCount,
      completedTodayCount: todayCounts.completed ?? 0,
      totalTodayCount: todayCounts.total,
      pendingWishCount,
      redeemRequestCount,
    };
  }

  function rejectUpgrade(socket: Duplex, statusLine: string): void {
    socket.write(`HTTP/1.1 ${statusLine}\r\nConnection: close\r\n\r\n`);
    socket.destroy();
  }

  function attach(httpServer: http.Server): void {
    if (attachedServer) {
      return;
    }

    const server = new WebSocketServer({ noServer: true });
    const handler = (req: IncomingMessage, socket: Duplex, head: Buffer) => {
      let url: URL;
      try {
        url = new URL(req.url ?? '/', 'http://localhost');
      } catch {
        rejectUpgrade(socket, '400 Bad Request');
        return;
      }

      if (url.pathname !== '/ws') {
        return;
      }

      const role = url.searchParams.get('role');
      if (role === 'parent') {
        const token = url.searchParams.get('token') ?? '';
        if (!deps.pinAuth.validateToken(token)) {
          rejectUpgrade(socket, '401 Unauthorized');
          return;
        }
      } else if (role !== 'child') {
        rejectUpgrade(socket, '400 Bad Request');
        return;
      }

      server.handleUpgrade(req, socket, head, (ws) => {
        const entry: ClientEntry = { role, socket: ws };
        clients.add(entry);

        const cleanup = () => {
          clients.delete(entry);
        };
        ws.once('close', cleanup);
        ws.on('error', () => {
          cleanup();
        });

        try {
          const snapshotNow = now();
          const snapshotEvent: RealtimeEvent<LiveStatusDTO> = {
            type: 'state_snapshot',
            timestamp: snapshotNow.toISOString(),
            payload: getLiveStatus(snapshotNow),
          };
          ws.send(JSON.stringify(snapshotEvent));
        } catch (err) {
          console.error('[wsHub] 发送初始快照失败:', err);
        }
      });
    };

    wss = server;
    attachedServer = httpServer;
    upgradeHandler = handler;
    httpServer.on('upgrade', handler);
  }

  function broadcast(event: RealtimeEvent): void {
    if (clients.size === 0) {
      return;
    }
    const serialized = JSON.stringify(event);
    for (const entry of clients) {
      if (entry.socket.readyState !== WebSocket.OPEN) {
        continue;
      }
      try {
        entry.socket.send(serialized);
      } catch (err) {
        console.error('[wsHub] 广播消息失败:', err);
      }
    }
  }

  async function close(): Promise<void> {
    if (attachedServer && upgradeHandler) {
      attachedServer.off('upgrade', upgradeHandler);
      attachedServer = null;
      upgradeHandler = null;
    }
    for (const entry of clients) {
      try {
        entry.socket.terminate();
      } catch {
        // ignore close errors
      }
    }
    clients.clear();
    if (wss) {
      const serverToClose = wss;
      wss = null;
      await new Promise<void>((resolve) => serverToClose.close(() => resolve()));
    }
  }

  return {
    attach,
    broadcast,
    getLiveStatus,
    close,
  };
}
