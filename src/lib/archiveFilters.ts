import type { Job } from '../types';
import { jobCategoryLabel, type JobCategoryFilter } from './jobCategories';
import {
  ARCHIVE_ALL_MONTHS,
  archiveMonthLabel,
  filterJobsByArchiveMonth,
  type ArchiveMonthFilter,
} from './archiveMonths';

/** The Archive's three filters — completion month, who completed the job, and
 *  job type — applied together: a job shows only when it matches every one
 *  that is set. Mirrored by the mobile app (lib/pages/archive_filters.dart). */

export const ARCHIVE_ALL_COMPLETERS = 'all';
/** Completed jobs whose `completedByName` is blank (legacy records) still have
 *  to be reachable, the same way the month filter keeps an Unknown month. */
export const ARCHIVE_UNKNOWN_COMPLETER = 'unknown';
export const ARCHIVE_ALL_COMPLETERS_LABEL = 'All people';
export const ARCHIVE_UNKNOWN_COMPLETER_LABEL = 'Unknown';
export const ARCHIVE_ALL_JOB_TYPES_LABEL = 'All job types';

/** A person is filtered by the name the card prints under "Completed by".
 *  Prefixed so no name — not even one spelled "all" — can collide with the
 *  two reserved values. */
export type ArchiveCompletedByFilter =
  | typeof ARCHIVE_ALL_COMPLETERS
  | typeof ARCHIVE_UNKNOWN_COMPLETER
  | `person:${string}`;

export interface ArchiveCompletedByOption {
  value: ArchiveCompletedByFilter;
  label: string;
}

export interface ArchiveFilters {
  month: ArchiveMonthFilter;
  completedBy: ArchiveCompletedByFilter;
  jobType: JobCategoryFilter;
}

export const ARCHIVE_NO_FILTERS: ArchiveFilters = {
  month: ARCHIVE_ALL_MONTHS,
  completedBy: ARCHIVE_ALL_COMPLETERS,
  jobType: 'all',
};

/** The name on the card's "Completed by" line, or null when none was recorded. */
export function archiveCompletedByName(job: Job): string | null {
  const name = job.completedByName.trim();
  return name ? name : null;
}

export function archiveCompletedByValue(job: Job): ArchiveCompletedByFilter {
  const name = archiveCompletedByName(job);
  return name === null ? ARCHIVE_UNKNOWN_COMPLETER : `person:${name}`;
}

export function archiveCompletedByLabel(value: ArchiveCompletedByFilter): string {
  if (value === ARCHIVE_ALL_COMPLETERS) return ARCHIVE_ALL_COMPLETERS_LABEL;
  if (value === ARCHIVE_UNKNOWN_COMPLETER) return ARCHIVE_UNKNOWN_COMPLETER_LABEL;
  return value.slice('person:'.length);
}

/** Case-insensitive code-unit order, so web and mobile list names identically. */
function compareNames(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Everyone who completed an archived job, A–Z, with Unknown last. "All
 *  people" is not included: the select renders it as its own first option. */
export function archiveCompletedByOptions(jobs: readonly Job[]): ArchiveCompletedByOption[] {
  const names = new Set<string>();
  let hasUnknown = false;
  for (const job of jobs) {
    if (job.status !== 'completed') continue;
    const name = archiveCompletedByName(job);
    if (name === null) hasUnknown = true;
    else names.add(name);
  }
  const options: ArchiveCompletedByOption[] = [...names]
    .sort(compareNames)
    .map((name) => ({ value: `person:${name}`, label: name }));
  if (hasUnknown) {
    options.push({ value: ARCHIVE_UNKNOWN_COMPLETER, label: ARCHIVE_UNKNOWN_COMPLETER_LABEL });
  }
  return options;
}

/** True while `value` still names someone in the archive. A restore or delete
 *  can remove the last job a person completed; the page then falls back to
 *  All people, exactly as the month filter falls back to All months. */
export function isArchiveCompletedByAvailable(
  value: ArchiveCompletedByFilter,
  options: readonly ArchiveCompletedByOption[],
): boolean {
  return value === ARCHIVE_ALL_COMPLETERS || options.some((option) => option.value === value);
}

export function isArchiveFiltered(filters: ArchiveFilters): boolean {
  return (
    filters.month !== ARCHIVE_ALL_MONTHS ||
    filters.completedBy !== ARCHIVE_ALL_COMPLETERS ||
    filters.jobType !== 'all'
  );
}

/** Archived jobs that match every active filter, in the order given. */
export function filterArchivedJobs(jobs: readonly Job[], filters: ArchiveFilters): Job[] {
  return filterJobsByArchiveMonth(jobs, filters.month).filter(
    (job) =>
      (filters.completedBy === ARCHIVE_ALL_COMPLETERS ||
        archiveCompletedByValue(job) === filters.completedBy) &&
      (filters.jobType === 'all' || job.category === filters.jobType),
  );
}

/** "5 completed jobs, newest first" with nothing set; otherwise the count and
 *  each active filter, e.g. "2 completed jobs in September 2025 · Sam Lee ·
 *  Manufacturing". */
export function archiveSubtitle(count: number, filters: ArchiveFilters): string {
  const jobs = `${count} completed job${count === 1 ? '' : 's'}`;
  if (!isArchiveFiltered(filters)) return `${jobs}, newest first`;
  const month = filters.month === ARCHIVE_ALL_MONTHS ? '' : ` in ${archiveMonthLabel(filters.month)}`;
  const parts: string[] = [];
  if (filters.completedBy !== ARCHIVE_ALL_COMPLETERS) {
    parts.push(
      filters.completedBy === ARCHIVE_UNKNOWN_COMPLETER
        ? 'completed by unknown'
        : `completed by ${archiveCompletedByLabel(filters.completedBy)}`,
    );
  }
  if (filters.jobType !== 'all') parts.push(jobCategoryLabel(filters.jobType));
  return [`${jobs}${month}`, ...parts].join(' · ');
}
