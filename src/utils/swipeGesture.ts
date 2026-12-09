export type SwipeReleaseOutcome = 'closed' | 'open' | 'delete';

export const SWIPE_REVEAL_WIDTH = 88;
export const SWIPE_MAX_DISTANCE = 156;
export const SWIPE_DIRECTION_LOCK_PX = 8;

export function computeSwipeOffset(
  deltaX: number,
  initialOffset: number,
  revealWidth = SWIPE_REVEAL_WIDTH,
  maxDistance = SWIPE_MAX_DISTANCE
): number {
  const raw = initialOffset + deltaX;
  if (raw >= 0) {
    // Slight elastic resistance if dragging right past resting position
    return Math.min(10, Math.round(raw * 0.18));
  }
  if (raw < -revealWidth) {
    const excess = raw + revealWidth;
    const damped = -revealWidth + excess * 0.6;
    return Math.max(-maxDistance, Math.round(damped));
  }
  return Math.round(raw);
}

export function resolveSwipeRelease(
  offsetX: number,
  velocityPxPerMs: number,
  rowWidth = 320,
  revealWidth = SWIPE_REVEAL_WIDTH
): SwipeReleaseOutcome {
  const fullSwipeTrigger = -Math.max(120, Math.round(Math.min(168, rowWidth * 0.42)));
  if (
    offsetX <= fullSwipeTrigger ||
    (offsetX <= -(revealWidth - 4) && velocityPxPerMs <= -0.65)
  ) {
    return 'delete';
  }
  if (offsetX <= -(revealWidth * 0.5) || (offsetX <= -24 && velocityPxPerMs <= -0.35)) {
    return 'open';
  }
  return 'closed';
}
