import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthState } from '../context/AuthProvider';
import type { AppUser, Machine } from '../types';
import Maintenance from '../pages/Maintenance';
import { buildReport, machineDowntime, type MachineDowntimeRow } from '../lib/reportData';
import { formatHours, formatPercent } from '../lib/reportFormat';
import { currentMonthPeriod, type ReportPeriod } from '../lib/reportPeriods';
import {
  fixtureGeneratedBy,
  fixtureHazards,
  fixtureJobs,
  fixtureMachines,
  fixtureMaterials,
  fixtureNow,
  fixturePeriods,
} from './reportFixture';

/** A machine's History tab offers its downtime, which is the same downtime
 *  the downloadable report prints for that machine and period. Checked against the shared report fixture, which
 *  holds repaired breakdowns, one spanning a month boundary, and a machine
 *  that is down right now. */
const testState = vi.hoisted(() => ({
  auth: null as unknown,
  machines: null as unknown,
  toast: vi.fn(),
  logCheckedMaintenance: vi.fn(async () => ['Clean lens']),
}));

vi.mock('../context/AuthProvider', () => ({ useAuth: () => testState.auth }));
vi.mock('../context/AppearanceProvider', () => ({ useAppearance: () => ({ motionReduced: true }) }));
vi.mock('../routes/Workspace', () => ({ useMachinesOutlet: () => testState.machines }));
vi.mock('../components/Toast', () => ({ useToast: () => ({ toast: testState.toast }) }));

const people: AppUser[] = [
  { uid: 'staff-2', name: 'Sam Staff', email: 'sam@test.dev', role: 'staff', status: 'active', createdAt: null, updatedAt: null },
  // The team list includes the signed-in person too.
  { uid: 'manager-1', name: 'Mia Manager', email: 'mia@test.dev', role: 'manager', status: 'active', createdAt: null, updatedAt: null },
];
vi.mock('../services/userService', () => ({
  watchActiveUsers: (onUsers: (users: AppUser[]) => void) => {
    onUsers(people);
    return () => undefined;
  },
}));

vi.mock('../services/machineService', () => ({
  addMachine: vi.fn(),
  addProcedure: vi.fn(),
  assignMachineRepair: vi.fn(),
  deleteMachine: vi.fn(),
  editMachine: vi.fn(),
  filterMachines: (machines: Machine[]) => machines,
  logCheckedMaintenance: (...args: unknown[]) =>
    (testState.logCheckedMaintenance as (...a: unknown[]) => unknown)(...args),
  markMachineRepaired: vi.fn(),
  removeProcedure: vi.fn(),
  reportMachineDown: vi.fn(),
  setProcedureDone: vi.fn(),
}));

vi.mock('../lib/firebase', () => ({ db: {} }));

function signInAsMia() {
  const uid = 'manager-1';
  testState.auth = {
    authUser: { uid, email: 'mia@test.dev' } as AuthState['authUser'],
    profile: {
      uid,
      name: 'Mia Manager',
      email: 'mia@test.dev',
      role: 'manager',
      status: 'active',
      createdAt: null,
      updatedAt: null,
    },
    firstName: 'Mia',
    profileError: false,
    isActive: true,
    isAdmin: false,
    isManagerOrAdmin: true,
    actor: { uid, firstName: 'Mia', displayName: 'Mia Manager', email: 'mia@test.dev' },
    assigner: { uid, name: 'Mia Manager', role: 'manager' },
  } satisfies AuthState;
}

function reportRows(period: ReportPeriod, now: Date): MachineDowntimeRow[] {
  return buildReport({
    jobs: fixtureJobs,
    materials: fixtureMaterials,
    machines: fixtureMachines,
    hazards: fixtureHazards,
    period,
    now,
    generatedBy: fixtureGeneratedBy,
  }).downtime.machines;
}

function setMachines(machines: Machine[]) {
  testState.machines = { machines, loading: false, error: null, retry: vi.fn() };
}

function card(name: string): HTMLElement {
  return screen.getByRole('heading', { level: 2, name }).closest('article')!;
}

describe('machineDowntime matches the report', () => {
  it.each(fixturePeriods)('for every machine in the $name period', ({ period }) => {
    const rows = reportRows(period, fixtureNow);
    for (const machine of fixtureMachines) {
      const own = machineDowntime(machine, period, fixtureNow);
      const printed = rows.find((row) => row.name === machine.name);
      if (printed) {
        expect(own).toEqual(printed);
      } else {
        // The report leaves out machines with no breakdown in the period.
        expect(own.incidents).toEqual([]);
        expect(own.hours).toBe(0);
      }
    }
  });

  it('the fixture exercises both a repaired and a still-down machine this month', () => {
    const rows = reportRows(currentMonthPeriod(fixtureNow), fixtureNow);
    expect(rows.some((row) => row.incidents.some((i) => i.ongoing))).toBe(true);
    expect(rows.some((row) => row.incidents.some((i) => !i.ongoing))).toBe(true);
  });
});

/** Opens a machine's History, then its Downtime option. */
function openDowntime(name: string): HTMLElement {
  fireEvent.click(within(card(name)).getByRole('button', { name: /History/ }));
  const panel = screen.getByRole('dialog');
  fireEvent.click(within(panel).getByRole('radio', { name: 'Downtime' }));
  return within(panel).getByTestId('machine-downtime');
}

describe('machine downtime in History', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    signInAsMia();
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.setSystemTime(fixtureNow);
    setMachines(fixtureMachines);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps downtime off the card face', () => {
    render(<Maintenance />);
    for (const machine of fixtureMachines) {
      expect(within(card(machine.name)).queryByTestId('machine-downtime')).toBeNull();
    }
  });

  it('opens History on the maintenance log, with Downtime as the other option', () => {
    render(<Maintenance />);
    fireEvent.click(within(card(fixtureMachines[0].name)).getByRole('button', { name: /History/ }));
    const panel = screen.getByRole('dialog');
    const options = within(within(panel).getByRole('radiogroup', { name: 'History to show' }))
      .getAllByRole('radio');
    expect(options.map((o) => o.textContent)).toEqual(['Maintenance log', 'Downtime']);
    expect(options[0]).toHaveAttribute('aria-checked', 'true');
    expect(within(panel).queryByTestId('machine-downtime')).toBeNull();
  });

  it('shows each machine the hours, breakdowns, and availability the same-month report prints', () => {
    const rows = reportRows(currentMonthPeriod(fixtureNow), fixtureNow);
    expect(rows.length).toBeGreaterThan(0);

    for (const machine of fixtureMachines) {
      render(<Maintenance />);
      const section = openDowntime(machine.name);
      const row = rows.find((r) => r.name === machine.name);
      const hours = within(section).getByTestId('machine-downtime-hours');
      if (row) {
        expect(hours).toHaveTextContent(`${formatHours(row.hours)} down`);
        const n = row.incidents.length;
        expect(section).toHaveTextContent(
          `${n} breakdown${n === 1 ? '' : 's'} · ${formatPercent(row.availability)} available`,
        );
        // Each breakdown is listed with its share of the month.
        expect(within(section).getAllByRole('listitem')).toHaveLength(n);
        for (const incident of row.incidents) {
          expect(section).toHaveTextContent(formatHours(incident.hoursInPeriod));
        }
      } else {
        expect(hours).toHaveTextContent('No downtime');
        expect(section).toHaveTextContent('0 breakdowns · 100% available');
        expect(within(section).queryAllByRole('listitem')).toHaveLength(0);
      }
      expect(within(section).getByTestId('machine-downtime-period')).toHaveTextContent('October 2026');
      expect(within(section).getByTestId('machine-downtime-range')).toHaveTextContent(
        `1 Oct 2026 – 8 Oct 2026, 12:00${machine.status === 'down' ? ', still counting' : ''}. Same figures as the October 2026 report.`,
      );
      cleanup();
    }
  });

  it('keeps accruing while it is open', () => {
    render(<Maintenance />);
    const down = fixtureMachines.find((m) => m.status === 'down')!;
    const section = openDowntime(down.name);
    act(() => {
      vi.advanceTimersByTime(3 * 3_600_000);
    });
    const later = new Date(fixtureNow.getTime() + 3 * 3_600_000);
    const after = reportRows(currentMonthPeriod(later), later).find((r) => r.name === down.name)!;
    expect(within(section).getByTestId('machine-downtime-hours')).toHaveTextContent(
      `${formatHours(after.hours)} down`,
    );
  });

  it('rolls over to the new month on the 1st', () => {
    vi.setSystemTime(new Date(2026, 9, 31, 23, 59, 30));
    render(<Maintenance />);
    const section = openDowntime(fixtureMachines[0].name);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(within(section).getByTestId('machine-downtime-period')).toHaveTextContent('November 2026');
  });
});
