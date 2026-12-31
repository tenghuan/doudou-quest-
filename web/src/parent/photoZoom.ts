export const MIN_ZOOM_SCALE = 1;
export const MAX_ZOOM_SCALE = 4;
export const DOUBLE_TAP_ZOOM_SCALE = 2.5;
export const ZOOM_STEP = 0.5;

export interface Point2D {
  x: number;
  y: number;
}

export interface Size2D {
  width: number;
  height: number;
}

export interface TouchLikePoint {
  clientX: number;
  clientY: number;
}

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) {
    return MIN_ZOOM_SCALE;
  }
  const clamped = Math.min(MAX_ZOOM_SCALE, Math.max(MIN_ZOOM_SCALE, scale));
  return Math.round(clamped * 100) / 100;
}

export function getTouchDistance(t1: TouchLikePoint, t2: TouchLikePoint): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

export function clampPanOffset(
  offset: Point2D,
  scale: number,
  containerSize: Size2D,
): Point2D {
  if (scale <= MIN_ZOOM_SCALE) {
    return { x: 0, y: 0 };
  }
  const maxX = Math.max(0, ((scale - 1) * Math.max(0, containerSize.width)) / 2);
  const maxY = Math.max(0, ((scale - 1) * Math.max(0, containerSize.height)) / 2);
  return {
    x: Math.round(Math.min(maxX, Math.max(-maxX, offset.x)) * 10) / 10,
    y: Math.round(Math.min(maxY, Math.max(-maxY, offset.y)) * 10) / 10,
  };
}
