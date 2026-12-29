import { clamp } from './utils.js';

/** @typedef {'running' | 'paused' | 'expired'} TimerStatus */
/** @typedef {{ durationMs: number, status: TimerStatus, endsAt: number | null, remainingMs: number }} Timer */

/** @returns {Timer} */
export function createTimer(durationMs, now = Date.now()) {
  const safeDuration = Math.max(0, Number(durationMs) || 0);
  return {
    durationMs: safeDuration,
    status: 'running',
    endsAt: now + safeDuration,
    remainingMs: safeDuration,
  };
}

/** @returns {Timer} */
export function expireTimer(timer) {
  return {
    durationMs: Math.max(0, Number(timer?.durationMs) || 0),
    status: 'expired',
    endsAt: null,
    remainingMs: 0,
  };
}

export function remainingMs(timer, now = Date.now()) {
  if (!timer) return 0;
  const duration = Math.max(0, Number(timer.durationMs) || 0);
  if (timer.status === 'expired') return 0;
  if (timer.status === 'paused') return clamp(Number(timer.remainingMs) || 0, 0, duration);
  if (!Number.isFinite(Number(timer.endsAt))) return clamp(Number(timer.remainingMs) || 0, 0, duration);
  return clamp(Number(timer.endsAt) - now, 0, duration);
}

export function isTimerExpired(timer, now = Date.now()) {
  if (!timer) return false;
  if (timer.status === 'expired') return true;
  return timer.status === 'running' && remainingMs(timer, now) <= 0;
}

/** @returns {Timer} */
export function pauseTimer(timer, now = Date.now()) {
  if (!timer || timer.status !== 'running') return timer;
  const remaining = remainingMs(timer, now);
  if (remaining <= 0) return expireTimer(timer);
  return {
    durationMs: timer.durationMs,
    status: 'paused',
    endsAt: null,
    remainingMs: remaining,
  };
}

/** @returns {Timer} */
export function resumeTimer(timer, now = Date.now()) {
  if (!timer || timer.status !== 'paused') return timer;
  const remaining = remainingMs(timer, now);
  if (remaining <= 0) return expireTimer(timer);
  return {
    durationMs: timer.durationMs,
    status: 'running',
    endsAt: now + remaining,
    remainingMs: remaining,
  };
}

export function timerProgress(timer, now = Date.now()) {
  const duration = Math.max(0, Number(timer?.durationMs) || 0);
  if (duration <= 0) return 1;
  return clamp(1 - remainingMs(timer, now) / duration, 0, 1);
}

/**
 * Countdown text. Rounds up so a timer with 0.3s remaining still reads 00:01,
 * and reads 00:00 only once the timer has actually run out.
 */
export function formatClock(milliseconds) {
  const totalSeconds = Math.max(0, Math.ceil((Number(milliseconds) || 0) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (number) => String(number).padStart(2, '0');
  if (hours > 0) return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function timerUrgency(timer, now = Date.now()) {
  if (!timer) return 'normal';
  if (timer.status === 'paused') return 'paused';
  const remaining = remainingMs(timer, now);
  if (remaining <= 60_000) return 'danger';
  if (remaining <= 5 * 60_000) return 'warning';
  return 'normal';
}

/** Repair a timer loaded from storage without trusting its shape. */
export function restoreTimer(timer, now = Date.now()) {
  if (!timer || typeof timer !== 'object') return null;
  const durationMs = Math.max(0, Number(timer.durationMs) || 0);
  const status = ['running', 'paused', 'expired'].includes(timer.status) ? timer.status : 'paused';
  if (status === 'expired') {
    return { durationMs, status: 'expired', endsAt: null, remainingMs: 0 };
  }
  if (status === 'running') {
    const hasEndsAt = timer.endsAt !== null && timer.endsAt !== undefined && timer.endsAt !== '';
    const endsAt = hasEndsAt ? Number(timer.endsAt) : Number.NaN;
    if (!Number.isFinite(endsAt)) {
      return {
        durationMs,
        status: 'paused',
        endsAt: null,
        remainingMs: clamp(Number(timer.remainingMs) || 0, 0, durationMs),
      };
    }
    return {
      durationMs,
      status: 'running',
      endsAt,
      remainingMs: clamp(endsAt - now, 0, durationMs),
    };
  }
  return {
    durationMs,
    status: 'paused',
    endsAt: null,
    remainingMs: clamp(Number(timer.remainingMs) || 0, 0, durationMs),
  };
}
