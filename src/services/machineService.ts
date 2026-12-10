import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  Timestamp,
  deleteField,
  updateDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  toDate,
  type AppUser,
  type Machine,
  type MachineDowntimeRecord,
  type MaintenanceHistoryRecord,
  type MaintenanceProcedure,
} from '../types';
import { actorDisplayName, type Actor } from './jobService';
import { userDisplayName } from '../lib/userName';
import type { MaintenanceWorker } from '../lib/maintenanceLog';
import {
  canAssignMachineRepair,
  canMarkMachineRepaired,
  canReportMachineDown,
  type MachineViewer,
} from '../lib/machineStatus';

const machinesCol = collection(db, 'machines');

function parseProcedure(value: unknown, index: number): MaintenanceProcedure {
  const data = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    id:
      typeof data.id === 'string' && data.id.trim().length > 0
        ? data.id
        : `procedure-${index}`,
    title: typeof data.title === 'string' ? data.title : '',
    isDone: data.isDone === true,
  };
}

function parseProcedures(value: unknown): MaintenanceProcedure[] {
  if (!Array.isArray(value)) return [];
  return value.map(parseProcedure).filter((p) => p.title.trim().length > 0);
}

function parseHistoryRecord(value: unknown): MaintenanceHistoryRecord {
  const data = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return {
    completedAt: toDate(data.completedAt),
    procedureTitles: Array.isArray(data.procedureTitles)
      ? data.procedureTitles.filter((title): title is string => typeof title === 'string')
      : [],
    completedByName: text(data.completedByName),
    completedByUid: text(data.completedByUid),
    loggedByUid: text(data.loggedByUid),
    loggedByName: text(data.loggedByName),
    notes: typeof data.notes === 'string' ? data.notes : '',
  };
}

function parseMaintenanceHistory(value: unknown): MaintenanceHistoryRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(parseHistoryRecord)
    .filter((record) => record.procedureTitles.length > 0)
    .sort((a, b) => (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0));
}

export function parseMachine(id: string, data: Record<string, unknown>): Machine {
  return {
    id,
    name: typeof data.name === 'string' ? data.name : '',
    location: typeof data.location === 'string' ? data.location : '',
    notes: typeof data.notes === 'string' ? data.notes : '',
    procedures: parseProcedures(data.procedures),
    maintenanceHistory: parseMaintenanceHistory(data.maintenanceHistory),
    createdAt: toDate(data.createdAt),
    createdByUid: (data.createdByUid as string) ?? '',
    createdByName: (data.createdByName as string) ?? '',
    updatedAt: toDate(data.updatedAt),
    updatedByUid: (data.updatedByUid as string) ?? '',
    updatedByName: (data.updatedByName as string) ?? '',
    status: data.status === 'down' ? 'down' : 'operational',
    downReason: text(data.downReason),
    downSince: toDate(data.downSince),
    downReportedByName: text(data.downReportedByName),
    repairAssignedToUid: text(data.repairAssignedToUid),
    repairAssignedToName: text(data.repairAssignedToName),
    repairAssignedByName: text(data.repairAssignedByName),
    repairAssignedAt: toDate(data.repairAssignedAt),
    lastRepairedAt: toDate(data.lastRepairedAt),
    lastRepairedByName: text(data.lastRepairedByName),
    downtimeHistory: parseDowntimeHistory(data.downtimeHistory),
  };
}

function parseDowntimeRecord(value: unknown): MachineDowntimeRecord | null {
  const data = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const downSince = toDate(data.downSince);
  const repairedAt = toDate(data.repairedAt);
  // A record with no start or end has no duration to report.
  if (!downSince || !repairedAt) return null;
  return {
    downSince,
    repairedAt,
    reason: text(data.reason),
    reportedByName: text(data.reportedByName),
    repairedByName: text(data.repairedByName),
    assignedToName: text(data.assignedToName),
  };
}

function parseDowntimeHistory(value: unknown): MachineDowntimeRecord[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(parseDowntimeRecord)
    .filter((record): record is MachineDowntimeRecord => record !== null)
    .sort((a, b) => b.repairedAt.getTime() - a.repairedAt.getTime());
}

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function watchMachines(
  onMachines: (machines: Machine[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const q = query(machinesCol, orderBy('name', 'asc'));
  return onSnapshot(
    q,
    (snap) => onMachines(snap.docs.map((d) => parseMachine(d.id, d.data()))),
    onError,
  );
}

export interface MachineInput {
  name: string;
  location: string;
  notes: string;
}

function audit(actor: Actor) {
  return {
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: actorDisplayName(actor),
  };
}

export async function addMachine(actor: Actor, input: MachineInput): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new Error('Machine name is required.');
  const byName = actorDisplayName(actor);
  await addDoc(machinesCol, {
    name,
    location: input.location.trim(),
    notes: input.notes.trim(),
    procedures: [],
    maintenanceHistory: [],
    createdAt: serverTimestamp(),
    createdByUid: actor.uid,
    createdByName: byName,
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: byName,
  });
}

export async function editMachine(
  actor: Actor,
  machineId: string,
  input: MachineInput,
): Promise<void> {
  const name = input.name.trim();
  if (!name) throw new Error('Machine name is required.');
  await updateDoc(doc(db, 'machines', machineId), {
    name,
    location: input.location.trim(),
    notes: input.notes.trim(),
    ...audit(actor),
  });
}

export type MachineActor = Actor & MachineViewer;

/** Marks the machine down with `reason`. Reporting again while it is already
 *  down just updates the reason and keeps the original down-since time. */
export async function reportMachineDown(
  actor: MachineActor,
  machine: Machine,
  reason: string,
): Promise<void> {
  if (!canReportMachineDown(actor)) throw new Error('Your account cannot report machines down.');
  const trimmed = reason.trim();
  if (!trimmed) throw new Error('Say what is wrong with the machine.');
  const ref = doc(db, 'machines', machine.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This machine no longer exists.');
    const live = parseMachine(snap.id, snap.data());
    tx.update(ref, {
      status: 'down',
      downReason: trimmed,
      ...(live.status === 'down'
        ? {}
        : {
            downSince: serverTimestamp(),
            downReportedByUid: actor.uid,
            downReportedByName: actorDisplayName(actor),
          }),
      ...audit(actor),
    });
  });
}

/** Hands the repair to `assignee`, or clears the assignment when null. */
export async function assignMachineRepair(
  actor: MachineActor,
  machine: Machine,
  assignee: AppUser | null,
): Promise<void> {
  if (!canAssignMachineRepair(actor)) throw new Error('Only managers and admins assign repairs.');
  if (assignee && assignee.status !== 'active') {
    throw new Error('Repairs can only go to active accounts.');
  }
  if (assignee && assignee.role === 'awf') {
    throw new Error('AWF accounts cannot be assigned machine repairs.');
  }
  const ref = doc(db, 'machines', machine.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This machine no longer exists.');
    const live = parseMachine(snap.id, snap.data());
    if (live.status !== 'down') throw new Error('Only a machine that is down needs a repair.');
    tx.update(ref, {
      ...(assignee
        ? {
            repairAssignedToUid: assignee.uid,
            repairAssignedToName: userDisplayName(assignee),
            repairAssignedByUid: actor.uid,
            repairAssignedByName: actorDisplayName(actor),
            repairAssignedAt: serverTimestamp(),
          }
        : {
            repairAssignedToUid: '',
            repairAssignedToName: '',
            repairAssignedByUid: deleteField(),
            repairAssignedByName: deleteField(),
            repairAssignedAt: deleteField(),
          }),
      ...audit(actor),
    });
  });
}

/** Returns the machine to operational and clears the down and assignee
 *  fields, keeping only who repaired it and when. */
export async function markMachineRepaired(actor: MachineActor, machine: Machine): Promise<void> {
  if (!canMarkMachineRepaired(actor)) throw new Error('Your account cannot mark machines repaired.');
  const ref = doc(db, 'machines', machine.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This machine no longer exists.');
    const live = parseMachine(snap.id, snap.data());
    // The breakdown goes into the history before the down fields are cleared, so
    // a report can total downtime. Clamp repairedAt >= downSince to guard
    // against client clock skew producing negative MTTR.
    const now = new Date();
    const record: MachineDowntimeRecord | null =
      live.status === 'down' && live.downSince
        ? {
            downSince: live.downSince,
            repairedAt: now.getTime() < live.downSince.getTime() ? live.downSince : now,
            reason: live.downReason,
            reportedByName: live.downReportedByName,
            repairedByName: actorDisplayName(actor),
            assignedToName: live.repairAssignedToName,
          }
        : null;
    tx.update(ref, {
      ...(record ? { downtimeHistory: arrayUnion(record) } : {}),
      status: 'operational',
      downReason: '',
      downSince: deleteField(),
      downReportedByUid: '',
      downReportedByName: '',
      repairAssignedToUid: '',
      repairAssignedToName: '',
      repairAssignedByUid: deleteField(),
      repairAssignedByName: deleteField(),
      repairAssignedAt: deleteField(),
      lastRepairedAt: serverTimestamp(),
      lastRepairedByName: actorDisplayName(actor),
      ...audit(actor),
    });
  });
}

export async function deleteMachine(machineId: string): Promise<void> {
  await deleteDoc(doc(db, 'machines', machineId));
}

function createProcedureId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `procedure-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function updateProcedures(
  actor: Actor,
  machineId: string,
  getNext: (machine: Machine) => MaintenanceProcedure[],
): Promise<void> {
  const ref = doc(db, 'machines', machineId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This machine no longer exists.');
    const machine = parseMachine(snap.id, snap.data());
    tx.update(ref, {
      procedures: getNext(machine),
      ...audit(actor),
    });
  });
}

export async function addProcedure(
  actor: Actor,
  machineId: string,
  title: string,
): Promise<void> {
  const trimmed = title.trim();
  if (!trimmed) throw new Error('Procedure title is required.');
  await updateProcedures(actor, machineId, (machine) => [
    ...machine.procedures,
    { id: createProcedureId(), title: trimmed, isDone: false },
  ]);
}

export async function removeProcedure(
  actor: Actor,
  machineId: string,
  procedureId: string,
): Promise<void> {
  await updateProcedures(actor, machineId, (machine) =>
    machine.procedures.filter((procedure) => procedure.id !== procedureId),
  );
}

export async function setProcedureDone(
  actor: Actor,
  machineId: string,
  procedureId: string,
  isDone: boolean,
): Promise<void> {
  await updateProcedures(actor, machineId, (machine) =>
    machine.procedures.map((procedure) =>
      procedure.id === procedureId ? { ...procedure, isDone } : procedure,
    ),
  );
}

/** Logs the checked procedures as done by `doneBy`, who need not be the
 *  person logging them. */
export async function logCheckedMaintenance(
  actor: Actor,
  machineId: string,
  doneBy: MaintenanceWorker,
  notes = '',
): Promise<string[]> {
  const ref = doc(db, 'machines', machineId);
  const doneByName = doneBy.name.trim();
  const trimmedNotes = notes.trim();
  let completedTitles: string[] = [];

  if (!doneByName) throw new Error('Say who did the maintenance.');

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This machine no longer exists.');
    const machine = parseMachine(snap.id, snap.data());
    completedTitles = machine.procedures
      .filter((procedure) => procedure.isDone)
      .map((procedure) => procedure.title);

    if (completedTitles.length === 0) {
      throw new Error('Check at least one procedure before logging maintenance.');
    }

    const resetProcedures = machine.procedures.map((procedure) => ({
      ...procedure,
      isDone: false,
    }));

    tx.update(ref, {
      procedures: resetProcedures,
      // Appended rather than rewritten, so fields this version does not know
      // about survive. Readers sort the history by date.
      maintenanceHistory: arrayUnion({
        completedAt: Timestamp.now(),
        procedureTitles: completedTitles,
        completedByName: doneByName,
        completedByUid: doneBy.uid,
        loggedByUid: actor.uid,
        loggedByName: actorDisplayName(actor),
        notes: trimmedNotes,
      }),
      ...audit(actor),
    });
  });

  return completedTitles;
}

export function filterMachines(machines: Machine[], search: string): Machine[] {
  const term = search.trim().toLowerCase();
  if (!term) return machines;
  return machines.filter((machine) => {
    const haystack = [
      machine.name,
      machine.location,
      machine.downReason,
      machine.repairAssignedToName,
      ...machine.procedures.map((procedure) => procedure.title),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(term);
  });
}
