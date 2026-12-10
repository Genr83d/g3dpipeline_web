import type { Job } from '../types';
import { jobCategoryLabel, type JobCategoryFilter } from './jobCategories';
import {
  ARCHIVE_ALL_MONTHS,
  archiveMonthLabel,
  compareArchivedJobs,
  filterJobsByArchiveMonth,
  type ArchiveMonthFilter,
} from './archiveMonths';
import { preferPersonName } from './userName';

/** The Archive's three filters — completion month, who completed the job, and
 *  job type — applied together: a job shows only when it matches every one
 *  that is set. Mirrored by the mobile app (lib/pages/archive_filters.dart). */

export const ARCHIVE_ALL_COMPLETERS = 'all';
/** Completed jobs with neither a `completedByUid` nor a `completedByName`
 *  (legacy records) stay reachable, the same way the month filter keeps an
 *  Unknown month. */
export const ARCHIVE_UNKNOWN_COMPLETER = 'unknown';
export const ARCHIVE_ALL_COMPLETERS_LABEL = 'All people';
export const ARCHIVE_UNKNOWN_COMPLETER_LABEL = 'Unknown';
export const ARCHIVE_ALL_JOB_TYPES_LABEL = 'All job types';

/** A person is keyed by `uid:<completedByUid>` whenever a UID was recorded so
 *  historical name changes — such as mobile completions that saved only a
 *  first name ("Alex") alongside web completions that saved the full name
 *  ("Alex Griffiths") — stay merged into one person. Legacy records without a
 *  UID fall back to a case-folded `person:<name>` key. */
export type ArchiveCompletedByFilter =
  | typeof ARCHIVE_ALL_COMPLETERS
  | typeof ARCHIVE_UNKNOWN_COMPLETER
  | `uid:${string}`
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

/** The raw name recorded under `completedByName`, or null when blank. */
export function archiveCompletedByName(job: Job): string | null {
  const name = job.completedByName.trim();
  return name ? name : null;
}

export function archiveCompletedByValue(job: Job): ArchiveCompletedByFilter {
  const uid = job.completedByUid.trim();
  if (uid) return `uid:${uid}`;
  const name = archiveCompletedByName(job);
  return name === null ? ARCHIVE_UNKNOWN_COMPLETER : `person:${name.toLowerCase()}`;
}

export function archiveCompletedByLabel(
  value: ArchiveCompletedByFilter,
  options: readonly ArchiveCompletedByOption[] = [],
): string {
  if (value === ARCHIVE_ALL_COMPLETERS) return ARCHIVE_ALL_COMPLETERS_LABEL;
  if (value === ARCHIVE_UNKNOWN_COMPLETER) return ARCHIVE_UNKNOWN_COMPLETER_LABEL;
  const matched = options.find((option) => option.value === value);
  if (matched) return matched.label;
  if (value.startsWith('person:')) return value.slice('person:'.length);
  return ARCHIVE_UNKNOWN_COMPLETER_LABEL;
}

/** Case-insensitive code-unit order, so web and mobile list names identically. */
function compareNames(a: string, b: string): number {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x !== y) return x < y ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Everyone who completed an archived job, deduplicated by UID when present,
 *  A–Z with Unknown last. "All people" is not included: the select renders it
 *  as its own first option. */
export function archiveCompletedByOptions(jobs: readonly Job[]): ArchiveCompletedByOption[] {
  // Process newest completions first (with deterministic id tiebreak) so
  // genuine same-tier renames pick the latest name regardless of input order.
  const completed = jobs
    .filter((job) => job.status === 'completed')
    .sort((a, b) => compareArchivedJobs(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const labelsByKey = new Map<ArchiveCompletedByFilter, string>();
  const collaboratorNamesByUid = new Map<string, string>();
  let hasUnknown = false;

  const recordUidHint = (uid: string, name: string) => {
    const trimmedUid = uid.trim();
    const trimmedName = name.trim();
    if (!trimmedUid || !trimmedName) return;
    collaboratorNamesByUid.set(
      trimmedUid,
      preferPersonName(collaboratorNamesByUid.get(trimmedUid) ?? '', trimmedName),
    );
  };

  for (const job of completed) {
    const key = archiveCompletedByValue(job);
    const name = archiveCompletedByName(job) ?? '';
    if (key === ARCHIVE_UNKNOWN_COMPLETER) {
      hasUnknown = true;
    } else {
      labelsByKey.set(key, preferPersonName(labelsByKey.get(key) ?? '', name));
    }

    if (job.assignedToUid) recordUidHint(job.assignedToUid, job.assignedToName);
    for (const collaborator of job.collaborators) {
      recordUidHint(collaborator.uid, collaborator.name);
    }
  }

  // Upgrade short/legacy completer names (e.g. "Alex" from mobile) using full
  // names recorded on collaborators/assignees for the same UID.
  const options: ArchiveCompletedByOption[] = [];
  for (const [key, recordedName] of labelsByKey) {
    let label = recordedName;
    if (key.startsWith('uid:')) {
      const uid = key.slice('uid:'.length);
      const hint = collaboratorNamesByUid.get(uid) ?? '';
      if (hint) label = preferPersonName(label, hint);
    }
    options.push({ value: key, label: label || ARCHIVE_UNKNOWN_COMPLETER_LABEL });
  }

  options.sort(
    (a, b) =>
      compareNames(a.label, b.label) ||
      (a.value < b.value ? -1 : a.value > b.value ? 1 : 0),
  );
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
export function archiveSubtitle(
  count: number,
  filters: ArchiveFilters,
  completedByOptions: readonly ArchiveCompletedByOption[] = [],
): string {
  const jobs = `${count} completed job${count === 1 ? '' : 's'}`;
  if (!isArchiveFiltered(filters)) return `${jobs}, newest first`;
  const month = filters.month === ARCHIVE_ALL_MONTHS ? '' : ` in ${archiveMonthLabel(filters.month)}`;
  const parts: string[] = [];
  if (filters.completedBy !== ARCHIVE_ALL_COMPLETERS) {
    parts.push(
      filters.completedBy === ARCHIVE_UNKNOWN_COMPLETER
        ? 'completed by unknown'
        : `completed by ${archiveCompletedByLabel(filters.completedBy, completedByOptions)}`,
    );
  }
  if (filters.jobType !== 'all') parts.push(jobCategoryLabel(filters.jobType));
  return [`${jobs}${month}`, ...parts].join(' · ');
}
