import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SWIPE_MAX_DISTANCE,
  SWIPE_REVEAL_WIDTH,
  computeSwipeOffset,
  resolveSwipeRelease,
} from './swipeGesture';

test('computeSwipeOffset tracks 1:1 left drag, damps past reveal width, and clamps at max distance', () => {
  assert.equal(computeSwipeOffset(-40, 0), -40);
  assert.equal(computeSwipeOffset(-SWIPE_REVEAL_WIDTH, 0), -SWIPE_REVEAL_WIDTH);
  const pastReveal = computeSwipeOffset(-130, 0);
  assert.ok(pastReveal < -SWIPE_REVEAL_WIDTH && pastReveal > -130);
  assert.equal(computeSwipeOffset(-500, 0), -SWIPE_MAX_DISTANCE);
  assert.ok(computeSwipeOffset(30, 0) <= 10);
});

test('resolveSwipeRelease distinguishes closed, open action tray, and full-swipe delete', () => {
  assert.equal(resolveSwipeRelease(-18, -0.05, 320), 'closed');
  assert.equal(resolveSwipeRelease(-62, -0.1, 320), 'open');
  assert.equal(resolveSwipeRelease(-30, -0.45, 320), 'open');
  assert.equal(resolveSwipeRelease(-138, -0.2, 320), 'delete');
  assert.equal(resolveSwipeRelease(-90, -0.75, 320), 'delete');
});
