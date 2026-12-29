import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createTimer,
  expireTimer,
  formatClock,
  isTimerExpired,
  pauseTimer,
  remainingMs,
  restoreTimer,
  resumeTimer,
  timerProgress,
  timerUrgency,
} from '../src/timer.js';

test('createTimer starts running with the full duration remaining', () => {
  const timer = createTimer(30 * 60_000, 1_000);
  assert.equal(timer.status, 'running');
  assert.equal(timer.endsAt, 1_801_000);
  assert.equal(remainingMs(timer, 1_000), 1_800_000);
  assert.equal(remainingMs(timer, 61_000), 1_740_000);
});

test('pause and resume preserve the exact remaining time', () => {
  const timer = createTimer(10_000, 0);
  const paused = pauseTimer(timer, 4_200);
  assert.equal(paused.status, 'paused');
  assert.equal(paused.endsAt, null);
  assert.equal(paused.remainingMs, 5_800);
  assert.equal(remainingMs(paused, 999_999), 5_800);

  const resumed = resumeTimer(paused, 50_000);
  assert.equal(resumed.status, 'running');
  assert.equal(resumed.endsAt, 55_800);
  assert.equal(remainingMs(resumed, 50_000), 5_800);
});

test('remaining time never drops below zero and expiry is detected', () => {
  const timer = createTimer(5_000, 0);
  assert.equal(remainingMs(timer, 99_000), 0);
  assert.equal(isTimerExpired(timer, 4_999), false);
  assert.equal(isTimerExpired(timer, 5_000), true);
  assert.equal(pauseTimer(timer, 5_001).status, 'expired');
  assert.equal(timerProgress(timer, 2_500), 0.5);
});

test('formatClock rounds up partial seconds and supports long timers', () => {
  assert.equal(formatClock(0), '00:00');
  assert.equal(formatClock(1), '00:01');
  assert.equal(formatClock(59_001), '01:00');
  assert.equal(formatClock(30 * 60_000), '30:00');
  assert.equal(formatClock(60 * 60_000), '1:00:00');
  assert.equal(formatClock(90 * 60_000 + 5_000), '1:30:05');
});

test('timerUrgency flags warning and danger windows and paused state', () => {
  const timer = createTimer(600_000, 0);
  assert.equal(timerUrgency(timer, 0), 'normal');
  assert.equal(timerUrgency(timer, 300_001), 'warning');
  assert.equal(timerUrgency(timer, 541_000), 'danger');
  assert.equal(timerUrgency({ ...timer, status: 'paused', remainingMs: 1_000 }, 0), 'paused');
});

test('expireTimer returns an expired timer with zero remaining', () => {
  const expired = expireTimer({ durationMs: 10_000, status: 'running', endsAt: 10_000, remainingMs: 10_000 });
  assert.deepEqual(expired, { durationMs: 10_000, status: 'expired', endsAt: null, remainingMs: 0 });
});

test('restoreTimer repairs malformed and expired timer records', () => {
  assert.equal(restoreTimer(null, 0), null);
  const running = restoreTimer({ durationMs: 60_000, status: 'running', endsAt: 100_000, remainingMs: 1 }, 40_000);
  assert.equal(running.status, 'running');
  assert.equal(running.remainingMs, 60_000);
  assert.equal(remainingMs(running, 40_000), 60_000);

  const expired = restoreTimer({ durationMs: 60_000, status: 'expired', endsAt: null, remainingMs: 100 }, 40_000);
  assert.equal(expired.status, 'expired');

  const badRunning = restoreTimer({ durationMs: 60_000, status: 'running', endsAt: null, remainingMs: 12_000 }, 40_000);
  assert.equal(badRunning.status, 'paused');
  assert.equal(badRunning.remainingMs, 12_000);

  const weird = restoreTimer({ durationMs: 25_000, status: 'nonsense', remainingMs: 999_999 }, 0);
  assert.equal(weird.status, 'paused');
  assert.equal(weird.remainingMs, 25_000);
});
