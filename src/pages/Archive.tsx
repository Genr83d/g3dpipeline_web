import { useMemo, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'framer-motion';
import { useJobsOutlet } from '../routes/Workspace';
import { useAuth } from '../context/AuthProvider';
import { useToast } from '../components/Toast';
import { JobCard } from '../components/JobCard';
import { EmptyState } from '../components/EmptyState';
import {
  JOB_DELETE_WARNING,
  JobConfirmDialog,
  JobConfirmSummary,
} from '../components/JobConfirmDialog';
import { JobCardSkeleton, Skeleton } from '../components/Skeleton';
import { PageHeader } from '../components/PageHeader';
import {
  IconCalendar,
  IconCheck,
  IconCloudOff,
  IconFilter,
  IconLayers,
  IconUser,
} from '../components/icons';
import { errorMessage } from '../lib/format';
import {
  ARCHIVE_ALL_MONTHS,
  ARCHIVE_ALL_MONTHS_LABEL,
  archiveMonthOptions,
  archivedJobs,
  isArchiveMonthAvailable,
  type ArchiveMonthFilter,
} from '../lib/archiveMonths';
import {
  ARCHIVE_ALL_COMPLETERS,
  ARCHIVE_ALL_COMPLETERS_LABEL,
  ARCHIVE_ALL_JOB_TYPES_LABEL,
  ARCHIVE_NO_FILTERS,
  ARCHIVE_UNKNOWN_COMPLETER,
  ARCHIVE_UNKNOWN_COMPLETER_LABEL,
  archiveCompletedByOptions,
  archiveCompletedByValue,
  archiveSubtitle,
  filterArchivedJobs,
  isArchiveCompletedByAvailable,
  type ArchiveCompletedByFilter,
} from '../lib/archiveFilters';
import { JOB_CATEGORY_OPTIONS, type JobCategoryFilter } from '../lib/jobCategories';
import { deleteJob, restoreJob } from '../services/jobService';
import type { Job } from '../types';

export default function Archive() {
  const { jobs, loading, error, retry } = useJobsOutlet();
  const { actor, isAdmin, isManagerOrAdmin } = useAuth();
  const { toast } = useToast();
  const [deleting, setDeleting] = useState<Job | null>(null);
  const [restoringIds, setRestoringIds] = useState<Set<string>>(() => new Set());
  const [month, setMonth] = useState<ArchiveMonthFilter>(ARCHIVE_ALL_MONTHS);
  const [completedBy, setCompletedBy] =
    useState<ArchiveCompletedByFilter>(ARCHIVE_ALL_COMPLETERS);
  const [jobType, setJobType] = useState<JobCategoryFilter>('all');

  const archived = useMemo(() => archivedJobs(jobs), [jobs]);
  const monthOptions = useMemo(() => archiveMonthOptions(archived), [archived]);
  const completedByOptions = useMemo(() => archiveCompletedByOptions(archived), [archived]);
  const completedByLabels = useMemo(
    () => new Map(completedByOptions.map((option) => [option.value, option.label])),
    [completedByOptions],
  );

  // Restoring or deleting the last job of the month (or person) in view
  // empties it while the user is looking at it. Derive the effective filter
  // without mutating state during render so selects always carry a valid option.
  const effectiveMonth = isArchiveMonthAvailable(month, monthOptions)
    ? month
    : ARCHIVE_ALL_MONTHS;
  const effectiveCompletedBy = isArchiveCompletedByAvailable(completedBy, completedByOptions)
    ? completedBy
    : ARCHIVE_ALL_COMPLETERS;

  const filters = useMemo(
    () => ({ month: effectiveMonth, completedBy: effectiveCompletedBy, jobType }),
    [effectiveMonth, effectiveCompletedBy, jobType],
  );
  const visible = useMemo(() => filterArchivedJobs(archived, filters), [archived, filters]);

  function clearFilters() {
    setMonth(ARCHIVE_NO_FILTERS.month);
    setCompletedBy(ARCHIVE_NO_FILTERS.completedBy);
    setJobType(ARCHIVE_NO_FILTERS.jobType);
  }

  async function handleRestore(jobId: string, name: string) {
    if (restoringIds.has(jobId)) return;
    setRestoringIds((prev) => new Set(prev).add(jobId));
    try {
      await restoreJob(actor!, jobId);
      toast(`“${name}” is back in the pipeline.`, 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRestoringIds((prev) => {
        const next = new Set(prev);
        next.delete(jobId);
        return next;
      });
    }
  }

  async function handleDelete(job: Job) {
    await deleteJob(job.id);
    toast(`“${job.name}” deleted.`, 'success');
    setDeleting(null);
  }

  const subtitle = loading
    ? 'Connecting to shipped jobs...'
    : archiveSubtitle(visible.length, filters, completedByOptions);

  return (
    <div className="space-y-6" data-tour="archive-page">
      <PageHeader
        title="Archive"
        eyebrow="Completed output"
        subtitle={subtitle}
        actions={
          !loading && !error && archived.length > 0 ? (
            <div className="grid w-full gap-2 sm:flex sm:w-auto sm:flex-wrap sm:justify-end">
              <ArchiveFilterSelect
                id="archive-month-filter"
                tour="archive-month-filter"
                label="Filter by completion month"
                icon={IconCalendar}
                active={effectiveMonth !== ARCHIVE_ALL_MONTHS}
                value={effectiveMonth}
                onChange={(value) => setMonth(value as ArchiveMonthFilter)}
              >
                <option value={ARCHIVE_ALL_MONTHS}>{ARCHIVE_ALL_MONTHS_LABEL}</option>
                {monthOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </ArchiveFilterSelect>
              <ArchiveFilterSelect
                id="archive-completed-by-filter"
                tour="archive-completed-by-filter"
                label="Filter by who completed the job"
                icon={IconUser}
                active={effectiveCompletedBy !== ARCHIVE_ALL_COMPLETERS}
                value={effectiveCompletedBy}
                onChange={(value) => setCompletedBy(value as ArchiveCompletedByFilter)}
              >
                <option value={ARCHIVE_ALL_COMPLETERS}>{ARCHIVE_ALL_COMPLETERS_LABEL}</option>
                {completedByOptions.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </ArchiveFilterSelect>
              <ArchiveFilterSelect
                id="archive-job-type-filter"
                tour="archive-job-type-filter"
                label="Filter by job type"
                icon={IconLayers}
                active={jobType !== 'all'}
                value={jobType}
                onChange={(value) => setJobType(value as JobCategoryFilter)}
              >
                <option value="all">{ARCHIVE_ALL_JOB_TYPES_LABEL}</option>
                {JOB_CATEGORY_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </ArchiveFilterSelect>
            </div>
          ) : undefined
        }
      />

      {loading ? (
        <>
          <Skeleton className="h-20 max-w-sm" />
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <JobCardSkeleton />
            <JobCardSkeleton />
            <JobCardSkeleton />
          </div>
        </>
      ) : error ? (
        <EmptyState
          tone="danger"
          icon={<IconCloudOff className="h-7 w-7" />}
          title="Unable to Load Jobs"
          subtitle={error}
          action={<button className="btn-secondary" onClick={retry}>Retry</button>}
        />
      ) : archived.length === 0 ? (
        <EmptyState
          icon={<IconCheck className="h-7 w-7" />}
          title="Nothing shipped yet"
          subtitle="Completed jobs land here, newest first."
        />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<IconFilter className="h-7 w-7" />}
          title="No Matching Jobs"
          subtitle="No archived job matches every filter. Change a filter or clear them all."
          action={
            <button className="btn-secondary" onClick={clearFilters}>
              Clear filters
            </button>
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <AnimatePresence mode="popLayout">
            {visible.map((job) => {
              const completerKey = archiveCompletedByValue(job);
              const resolvedCompleter =
                completerKey === ARCHIVE_UNKNOWN_COMPLETER
                  ? undefined
                  : completedByLabels.get(completerKey);
              return (
                <JobCard
                  key={job.id}
                  job={job}
                  completedByLabel={
                    resolvedCompleter && resolvedCompleter !== ARCHIVE_UNKNOWN_COMPLETER_LABEL
                      ? resolvedCompleter
                      : undefined
                  }
                  onRestore={
                    isManagerOrAdmin && !restoringIds.has(job.id)
                      ? (j) => void handleRestore(j.id, j.name)
                      : undefined
                  }
                  onDelete={isAdmin ? setDeleting : undefined}
                />
              );
            })}
          </AnimatePresence>
        </div>
      )}

      <JobConfirmDialog
        open={deleting !== null}
        title="Delete Job?"
        confirmLabel="Delete Job"
        busyLabel="Deleting…"
        destructive
        warning={JOB_DELETE_WARNING}
        onCancel={() => setDeleting(null)}
        onConfirm={() => handleDelete(deleting!)}
      >
        {deleting && <JobConfirmSummary jobName={deleting.name} jobRef={deleting.orderNumber} />}
      </JobConfirmDialog>
    </div>
  );
}

/** One Archive filter, styled like the original month select: a leading icon
 *  that lights up, and a primary border, while the filter is narrowing. */
function ArchiveFilterSelect({
  id,
  tour,
  label,
  icon: Icon,
  active,
  value,
  onChange,
  children,
}: {
  id: string;
  tour: string;
  label: string;
  icon: (props: { className?: string }) => ReactNode;
  active: boolean;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <div className="relative w-full sm:w-auto" data-tour={tour}>
      <Icon
        className={`pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 transition-colors ${
          active ? 'text-primary dark:text-indigo-300' : 'text-slate-400'
        }`}
      />
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <select
        id={id}
        aria-label={label}
        className={`field w-full py-2 pl-9 sm:w-auto ${
          active
            ? 'border-primary/45 text-primary dark:border-indigo-400/45 dark:text-indigo-200'
            : ''
        }`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </div>
  );
}
