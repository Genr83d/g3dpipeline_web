import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthState } from '../context/AuthProvider';
import type { JobsState } from '../hooks/useJobs';
import type { AppUser, Job, UserRole } from '../types';
import Archive from '../pages/Archive';

const testState = vi.hoisted(() => ({
  auth: null as unknown,
  jobs: null as unknown,
  retry: vi.fn(),
  toast: vi.fn(),
  restoreJob: vi.fn(),
  deleteJob: vi.fn(),
}));

vi.mock('../context/AuthProvider', () => ({ useAuth: () => testState.auth }));
vi.mock('../context/AppearanceProvider', () => ({
  useAppearance: () => ({ motionReduced: true }),
}));
vi.mock('../routes/Workspace', () => ({ useJobsOutlet: () => testState.jobs }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ toast: testState.toast }) }));
vi.mock('../services/jobService', () => ({
  restoreJob: (...args: unknown[]) => testState.restoreJob(...args),
  deleteJob: (...args: unknown[]) => testState.deleteJob(...args),
}));

function setRole(role: UserRole) {
  const currentProfile: AppUser = {
    uid: 'current-user',
    name: 'Alex Worker',
    email: 'alex@example.com',
    role,
    status: 'active',
    createdAt: null,
    updatedAt: null,
  };
  testState.auth = {
    authUser: { uid: currentProfile.uid, email: currentProfile.email } as AuthState['authUser'],
    profile: currentProfile,
    firstName: 'Alex',
    profileError: false,
    isActive: true,
    isAdmin: role === 'admin',
    isManagerOrAdmin: role === 'manager' || role === 'admin',
    actor: {
      uid: currentProfile.uid,
      firstName: 'Alex',
      displayName: currentProfile.name,
      email: currentProfile.email,
    },
    assigner: { uid: currentProfile.uid, name: currentProfile.name, role },
  } satisfies AuthState;
}

/** Local constructors: `new Date(2026, 8, 15)` is September 2026 wherever the
 *  suite runs, while an ISO string near a month boundary is not. */
function job(overrides: Partial<Job> = {}): Job {
  return {
    tags: [],
    id: 'job-1',
    orderNumber: 'G3D-JOB-1',
    name: 'Event badges',
    customer: 'Receiver',
    quantity: 10,
    completedQuantity: 10,
    dueDate: new Date(2026, 5, 15, 23, 59, 59),
    status: 'completed',
    category: 'manufacturing',
    repairProcesses: [],
    isAwf: false,
    createdByUid: 'creator',
    createdByName: 'Creator',
    createdByEmail: 'creator@example.com',
    assignedToUid: '',
    assignedToName: '',
    assignedToRole: '',
    assignedByUid: '',
    assignedByName: '',
    assignedAt: null,
    collaborators: [],
    collaboratorUids: [],
    createdAt: null,
    updatedAt: null,
    startedAt: null,
    completedAt: new Date(2026, 8, 15, 12, 0, 0),
    completedByUid: 'current-user',
    completedByName: 'Alex Worker',
    updatedByUid: '',
    updatedByName: '',
    dueDateChangeNote: '',
    previousDueDate: null,
    dueDateChangedAt: null,
    dueDateChangedByUid: '',
    dueDateChangedByName: '',
    ...overrides,
  };
}

function jobsState(overrides: Partial<JobsState> = {}): JobsState {
  return { jobs: [], loading: false, error: null, retry: testState.retry, ...overrides };
}

/** The reader's own locale, formatted exactly as the page formats it. */
function monthLabel(year: number, monthIndex: number): string {
  return new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' }).format(
    new Date(year, monthIndex, 1),
  );
}

const AUG_2026 = monthLabel(2026, 7);

const monthFilter = () =>
  screen.getByLabelText('Filter by completion month') as HTMLSelectElement;
const completedByFilter = () =>
  screen.getByLabelText('Filter by who completed the job') as HTMLSelectElement;
const jobTypeFilter = () => screen.getByLabelText('Filter by job type') as HTMLSelectElement;

function cardNames(): string[] {
  return screen.queryAllByRole('heading', { level: 3 }).map((h) => h.textContent ?? '');
}

/** Leaving cards play their exit animation before unmounting. */
async function expectCards(names: string[]) {
  await waitFor(() => expect(cardNames()).toEqual(names));
}

function optionLabels(select: HTMLSelectElement): string[] {
  return within(select)
    .getAllByRole('option')
    .map((option) => option.textContent ?? '');
}

// Newest completion first, so the expected order below is A, B, C, D, E, F, G.
const archiveJobs: Job[] = [
  job({ id: 'a', name: 'A sam mfg sept', completedByName: 'Sam Lee', completedByUid: 'sam', category: 'manufacturing', completedAt: new Date(2026, 8, 25) }),
  job({ id: 'b', name: 'B sam software sept', completedByName: 'Sam Lee', completedByUid: 'sam', category: 'softwareDevelopment', quantity: 1, completedAt: new Date(2026, 8, 20) }),
  job({ id: 'c', name: 'C priya mfg sept', completedByName: 'Priya Shah', completedByUid: 'priya', category: 'manufacturing', completedAt: new Date(2026, 8, 10) }),
  job({ id: 'd', name: 'D priya design aug', completedByName: 'Priya Shah', completedByUid: 'priya', category: 'design', completedAt: new Date(2026, 7, 28) }),
  job({ id: 'e', name: 'E sam mfg aug', completedByName: 'Sam Lee', completedByUid: 'sam', category: 'manufacturing', completedAt: new Date(2026, 7, 20) }),
  job({ id: 'f', name: 'F unknown repair aug', completedByName: '', completedByUid: '', category: 'repair', completedAt: new Date(2026, 7, 5) }),
  job({ id: 'g', name: 'G alex misc 2025', completedByName: 'Alex Worker', category: 'miscellaneous', autoCompleted: true, completedAt: new Date(2025, 8, 4) }),
  // Not completed: never in the archive, whatever the filters say.
  job({ id: 'p', name: 'P pending sam', status: 'pending', completedByName: 'Sam Lee', completedAt: null }),
];

const ALL = ['A sam mfg sept', 'B sam software sept', 'C priya mfg sept', 'D priya design aug', 'E sam mfg aug', 'F unknown repair aug', 'G alex misc 2025'];

beforeEach(() => {
  setRole('manager');
  testState.jobs = jobsState({ jobs: archiveJobs });
  testState.restoreJob.mockResolvedValue(undefined);
  testState.deleteJob.mockResolvedValue(undefined);
});

describe('Archive filters: defaults and options', () => {
  it('renders Completed by and Job Type beside Month, all defaulting to All', async () => {
    render(<Archive />);
    expect(monthFilter().value).toBe('all');
    expect(completedByFilter().value).toBe('all');
    expect(jobTypeFilter().value).toBe('all');
    expect(completedByFilter()).toHaveAttribute('id', 'archive-completed-by-filter');
    expect(jobTypeFilter()).toHaveAttribute('id', 'archive-job-type-filter');
    // Same control as the month filter: the shared field class and icon slot.
    for (const select of [completedByFilter(), jobTypeFilter()]) {
      expect(select.className).toBe(monthFilter().className);
    }
    await expectCards(ALL);
  });

  it('lists everyone who completed an archived job A–Z, Unknown last, and no pending job', () => {
    render(<Archive />);
    expect(optionLabels(completedByFilter())).toEqual([
      'All people',
      'Alex Worker',
      'Priya Shah',
      'Sam Lee',
      'Unknown',
    ]);
  });

  it('offers every job type the app defines, not just ones in the archive', () => {
    testState.jobs = jobsState({ jobs: [archiveJobs[0]] });
    render(<Archive />);
    expect(optionLabels(jobTypeFilter())).toEqual([
      'All job types',
      'Manufacturing',
      'Repair',
      'Design',
      'Software development',
      'Miscellaneous',
    ]);
  });
});

describe('Archive filters individually', () => {
  it('Completed by shows only jobs completed by that person', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(completedByFilter(), 'uid:sam');
    await expectCards(['A sam mfg sept', 'B sam software sept', 'E sam mfg aug']);
    // Every card left on screen says Sam Lee on its Completed by line.
    const rows = screen.getAllByText('Completed by').map((label) => label.closest('div.flex'));
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row?.textContent).toBe('Completed bySam Lee');
    expect(completedByFilter().className).toContain('border-primary/45');
  });

  it('Completed by Unknown reaches jobs with no recorded finisher', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(completedByFilter(), 'unknown');
    await expectCards(['F unknown repair aug']);
  });

  it('matches an auto-completed job by the person who completed it', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(completedByFilter(), 'uid:current-user');
    await expectCards(['G alex misc 2025']);
  });

  it.each([
    ['manufacturing', ['A sam mfg sept', 'C priya mfg sept', 'E sam mfg aug']],
    ['softwareDevelopment', ['B sam software sept']],
    ['design', ['D priya design aug']],
    ['repair', ['F unknown repair aug']],
    ['miscellaneous', ['G alex misc 2025']],
  ])('Job Type %s shows only that type', async (type, expected) => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(jobTypeFilter(), type);
    await expectCards(expected);
    expect(jobTypeFilter().className).toContain('border-primary/45');
  });

  it('returning a filter to All restores the full archive', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(jobTypeFilter(), 'design');
    await user.selectOptions(jobTypeFilter(), 'all');
    await user.selectOptions(completedByFilter(), 'uid:priya');
    await user.selectOptions(completedByFilter(), 'all');
    await expectCards(ALL);
    expect(screen.getByText('7 completed jobs, newest first')).toBeInTheDocument();
  });
});

describe('Archive filters together', () => {
  it('Completed by + Job Type shows only jobs matching both', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(completedByFilter(), 'uid:sam');
    await user.selectOptions(jobTypeFilter(), 'manufacturing');
    await expectCards(['A sam mfg sept', 'E sam mfg aug']);
  });

  it('Month + Job Type shows only jobs matching both', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(monthFilter(), '2026-09');
    await user.selectOptions(jobTypeFilter(), 'manufacturing');
    await expectCards(['A sam mfg sept', 'C priya mfg sept']);
  });

  it('Month + Completed by shows only jobs matching both', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(monthFilter(), '2026-08');
    await user.selectOptions(completedByFilter(), 'uid:priya');
    await expectCards(['D priya design aug']);
  });

  it('all three at once show only jobs matching every one, and say so', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(monthFilter(), '2026-08');
    await user.selectOptions(completedByFilter(), 'uid:sam');
    await user.selectOptions(jobTypeFilter(), 'manufacturing');
    await expectCards(['E sam mfg aug']);
    expect(
      screen.getByText(`1 completed job in ${AUG_2026} · completed by Sam Lee · Manufacturing`),
    ).toBeInTheDocument();
  });

  it('the order filters are set in does not matter', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(jobTypeFilter(), 'manufacturing');
    await user.selectOptions(completedByFilter(), 'uid:sam');
    await user.selectOptions(monthFilter(), '2026-08');
    await expectCards(['E sam mfg aug']);
  });

  it('an empty combination explains itself, and Clear filters resets all three', async () => {
    const user = userEvent.setup();
    render(<Archive />);
    await user.selectOptions(completedByFilter(), 'uid:priya');
    await user.selectOptions(jobTypeFilter(), 'softwareDevelopment');
    await expectCards([]);
    expect(screen.getByText('No Matching Jobs')).toBeInTheDocument();
    expect(screen.getByText('0 completed jobs · completed by Priya Shah · Software development')).toBeInTheDocument();
    // The filters stay on screen so the user can loosen one.
    expect(completedByFilter().value).toBe('uid:priya');

    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(monthFilter().value).toBe('all');
    expect(completedByFilter().value).toBe('all');
    expect(jobTypeFilter().value).toBe('all');
    await expectCards(ALL);
  });
});

describe('Archive filters under live data', () => {
  it('falls back to All people when the selected person loses their last job, keeping the other filters', async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Archive />);
    await user.selectOptions(jobTypeFilter(), 'repair');
    await user.selectOptions(completedByFilter(), 'unknown');
    await expectCards(['F unknown repair aug']);

    testState.jobs = jobsState({ jobs: archiveJobs.filter((j) => j.id !== 'f') });
    rerender(<Archive />);

    await waitFor(() => expect(completedByFilter().value).toBe('all'));
    expect(optionLabels(completedByFilter())).not.toContain('Unknown');
    expect(jobTypeFilter().value).toBe('repair');
    expect(screen.getByText('No Matching Jobs')).toBeInTheDocument();
  });

  it('adds a person as soon as they complete a job', () => {
    const { rerender } = render(<Archive />);
    testState.jobs = jobsState({
      jobs: [...archiveJobs, job({ id: 'z', name: 'Z', completedByUid: 'zoe', completedByName: 'Zoe Park' })],
    });
    rerender(<Archive />);
    expect(optionLabels(completedByFilter())).toContain('Zoe Park');
  });
});

describe('Archive person deduplication by UID', () => {
  it('merges first-name-only mobile completions with full-name web completions for the same UID', async () => {
    const user = userEvent.setup();
    testState.jobs = jobsState({
      jobs: [
        job({
          id: 'mobile-alex',
          name: 'Music Club Pins',
          completedByUid: 'uid-alex',
          completedByName: 'Alex',
          completedAt: new Date(2026, 11, 2),
        }),
        job({
          id: 'web-alex',
          name: 'Robotics Badges',
          completedByUid: 'uid-alex',
          completedByName: 'Alex Griffiths',
          completedAt: new Date(2026, 10, 20),
        }),
        job({
          id: 'mobile-lavaughn',
          name: 'Laser Plaque',
          completedByUid: 'uid-lavaughn',
          completedByName: 'Lavaughn',
          collaborators: [{ uid: 'uid-lavaughn', name: 'Lavaughn Stephenson', role: 'staff' }],
          collaboratorUids: ['uid-lavaughn'],
          completedAt: new Date(2026, 11, 1),
        }),
        job({
          id: 'legacy-no-uid-1',
          name: 'Legacy Order 1',
          completedByUid: '',
          completedByName: 'Sam Lee',
          completedAt: new Date(2026, 9, 10),
        }),
        job({
          id: 'legacy-no-uid-2',
          name: 'Legacy Order 2',
          completedByUid: '',
          completedByName: 'sam lee',
          completedAt: new Date(2026, 9, 5),
        }),
      ],
    });

    render(<Archive />);

    // Only one Alex Griffiths, one Lavaughn Stephenson (upgraded from collaborator
    // full name), and one case-folded legacy Sam Lee.
    expect(optionLabels(completedByFilter())).toEqual([
      'All people',
      'Alex Griffiths',
      'Lavaughn Stephenson',
      'Sam Lee',
    ]);

    await user.selectOptions(completedByFilter(), 'uid:uid-alex');
    await expectCards(['Music Club Pins', 'Robotics Badges']);
    expect(screen.getByText('2 completed jobs · completed by Alex Griffiths')).toBeInTheDocument();
    // Both cards display the resolved full name, even the mobile job that stored "Alex".
    const rows = screen.getAllByText('Completed by').map((label) => label.closest('div.flex'));
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(row?.textContent).toBe('Completed byAlex Griffiths');

    await user.selectOptions(completedByFilter(), 'uid:uid-lavaughn');
    await expectCards(['Laser Plaque']);
    expect(screen.getByText('1 completed job · completed by Lavaughn Stephenson')).toBeInTheDocument();

    await user.selectOptions(completedByFilter(), 'person:sam lee');
    await expectCards(['Legacy Order 1', 'Legacy Order 2']);
  });

  it('picks the newer full name when a user renames their profile between jobs', () => {
    testState.jobs = jobsState({
      jobs: [
        job({
          id: 'old-name',
          name: 'Earlier Job',
          completedByUid: 'uid-rename',
          completedByName: 'Alex Oldname',
          completedAt: new Date(2026, 7, 1),
        }),
        job({
          id: 'new-name',
          name: 'Later Job',
          completedByUid: 'uid-rename',
          completedByName: 'Alex Newname',
          completedAt: new Date(2026, 9, 1),
        }),
      ],
    });

    render(<Archive />);
    expect(optionLabels(completedByFilter())).toEqual(['All people', 'Alex Newname']);
  });
});
