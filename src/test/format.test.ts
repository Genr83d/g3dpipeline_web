import { describe, expect, it } from 'vitest';
import { errorMessage, fromDateInputValue } from '../lib/format';
import { isOverdue, type Job } from '../types';

describe('errorMessage', () => {
  it('keeps concise domain errors that are safe to show', () => {
    expect(errorMessage(new Error('This job is assigned to someone else.'))).toBe(
      'This job is assigned to someone else.',
    );
  });

  it('never exposes Firebase exception details or index URLs', () => {
    const raw = Object.assign(
      new Error(
        'FirebaseError: The query requires an index. Create it at https://console.firebase.google.com/raw-index',
      ),
      { code: 'failed-precondition' },
    );

    const message = errorMessage(raw);
    expect(message).toBe('This action is temporarily unavailable. Please try again shortly.');
    expect(message).not.toMatch(/Firebase|https?:\/\/|raw-index/i);
  });
});

describe('deadline parsing and overdue parity', () => {
  it('parses date inputs to local end-of-day 23:59:59.999', () => {
    const parsed = fromDateInputValue('2026-10-05');
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(9);
    expect(parsed.getDate()).toBe(5);
    expect(parsed.getHours()).toBe(23);
    expect(parsed.getMinutes()).toBe(59);
    expect(parsed.getSeconds()).toBe(59);
    expect(parsed.getMilliseconds()).toBe(999);
  });

  it('treats a midnight mobile dueDate as due all day and overdue the next day', () => {
    const job = {
      status: 'started',
      dueDate: new Date(2026, 9, 5, 0, 0, 0, 0),
    } as Job;
    expect(isOverdue(job, new Date(2026, 9, 5, 14, 0, 0))).toBe(false);
    expect(isOverdue(job, new Date(2026, 9, 5, 23, 59, 59, 999))).toBe(false);
    expect(isOverdue(job, new Date(2026, 9, 6, 0, 0, 0, 0))).toBe(true);
  });
});
