import type { Timestamp } from 'firebase/firestore';

export type JobStatus = 'pending' | 'started' | 'completed';
export type JobCategory =
  | 'manufacturing'
  | 'repair'
  | 'design'
  | 'softwareDevelopment'
  | 'miscellaneous';
/** Explicit, selectable job classifications. Unlike the job name, a tag is
 *  chosen from a closed list, which is what makes it safe to hang stock
 *  deduction off. See src/lib/jobTags.ts for the options and their rules. */
export type JobTag = 'pins';
export type UserRole = 'staff' | 'awf' | 'manager' | 'admin';
export type UserStatus = 'pending' | 'active' | 'disabled' | 'removed';

export interface JobCollaborator {
  uid: string;
  name: string;
  role: UserRole;
}

/** One unit of work inside a job, tracking its own completion percentage
 *  (0–100) and the collaborator responsible for it. Repair jobs label these
 *  "repair processes"; every other category labels them "job sections". Legacy
 *  documents written before section ownership existed read collaboratorUid
 *  as ''. */
export interface JobSection {
  name: string;
  progress: number;
  collaboratorUid: string;
}

export interface Job {
  id: string;
  /** Stable display reference such as G3D-ABC123XY. Jobs created before the
   *  field existed derive one from their document ID — never blank in practice. */
  orderNumber: string;
  name: string;
  customer: string;
  quantity: number;
  completedQuantity: number;
  dueDate: Date;
  status: JobStatus;
  category: JobCategory;
  /** Every category's section list. The Firestore field keeps its original
   *  `repairProcesses` name so repair jobs written before sections existed
   *  keep working untouched. */
  repairProcesses: JobSection[];
  /** Tags this job acts under. Documents written before tags existed report
   *  the tag their name used to imply, so a legacy pin job keeps deducting
   *  stock and shows why on its card. */
  tags: JobTag[];
  isAwf: boolean;
  createdByUid: string;
  createdByName: string;
  createdByEmail: string;
  assignedToUid: string;
  assignedToName: string;
  assignedToRole: UserRole | '';
  assignedByUid: string;
  assignedByName: string;
  assignedAt: Date | null;
  collaborators: JobCollaborator[];
  collaboratorUids: string[];
  createdAt: Date | null;
  updatedAt: Date | null;
  startedAt: Date | null;
  completedAt: Date | null;
  completedByUid: string;
  completedByName: string;
  /** Completed by the end-of-day sweep rather than a click. Absent on jobs
   *  completed by hand. */
  autoCompleted?: boolean;
  updatedByUid: string;
  updatedByName: string;
  /** Latest deadline-change reason; legacy jobs without one read as ''. */
  dueDateChangeNote: string;
  /** Deadline that preceded the latest change; null when never changed. */
  previousDueDate: Date | null;
  dueDateChangedAt: Date | null;
  dueDateChangedByUid: string;
  dueDateChangedByName: string;
}

export interface Material {
  id: string;
  name: string;
  unit: string;
  quantity: number;
  totalQuantity: number;
  createdAt: Date | null;
  createdByUid: string;
  createdByName: string;
  updatedAt: Date | null;
  updatedByUid: string;
  updatedByName: string;
}

export interface MaintenanceProcedure {
  id: string;
  title: string;
  isDone: boolean;
}

export interface MaintenanceHistoryRecord {
  completedAt: Date | null;
  procedureTitles: string[];
  /** Who did the maintenance. Reports and older app versions read this. */
  completedByName: string;
  /** '' for someone outside the team, and on records from before the apps
   *  asked who did the work. */
  completedByUid: string;
  /** Who entered the record. '' on records from before the apps asked who
   *  did the work: on those, completedByName is whoever logged it. */
  loggedByUid: string;
  loggedByName: string;
  /** Optional maintenance-specific notes; legacy records without one read as ''. */
  notes: string;
}

export type MachineStatus = 'operational' | 'down';

/** One breakdown that was repaired: when the machine went down, when it came
 *  back, and who dealt with it. Kept so reports can total downtime. */
export interface MachineDowntimeRecord {
  downSince: Date;
  repairedAt: Date;
  reason: string;
  reportedByName: string;
  repairedByName: string;
  assignedToName: string;
}

export interface Machine {
  id: string;
  name: string;
  location: string;
  notes: string;
  procedures: MaintenanceProcedure[];
  maintenanceHistory: MaintenanceHistoryRecord[];
  createdAt: Date | null;
  createdByUid: string;
  createdByName: string;
  updatedAt: Date | null;
  updatedByUid: string;
  updatedByName: string;
  /** Machines saved before status existed read as 'operational'. Shared with
   *  the Flutter app; the Firestore rules there are authoritative. */
  status: MachineStatus;
  downReason: string;
  downSince: Date | null;
  downReportedByName: string;
  /** '' while nobody is assigned to the repair. */
  repairAssignedToUid: string;
  repairAssignedToName: string;
  repairAssignedByName: string;
  repairAssignedAt: Date | null;
  lastRepairedAt: Date | null;
  lastRepairedByName: string;
  /** Repaired breakdowns, newest first. */
  downtimeHistory: MachineDowntimeRecord[];
}

/** How bad a shop-floor hazard is, least to most severe. */
export type HazardSeverity = 'low' | 'medium' | 'high' | 'critical';
export type HazardStatus = 'open' | 'inProgress' | 'resolved';

/** A hazard someone reported on the shop floor, and who is sorting it out.
 *  Shared with the Flutter app; the Firestore rules there are authoritative. */
export interface Hazard {
  id: string;
  title: string;
  description: string;
  location: string;
  severity: HazardSeverity;
  status: HazardStatus;
  reportedByUid: string;
  reportedByName: string;
  /** '' while unassigned. */
  assignedToUid: string;
  assignedToName: string;
  assignedByName: string;
  assignedAt: Date | null;
  resolutionNote: string;
  resolvedAt: Date | null;
  resolvedByName: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface AppUser {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  createdAt: Date | null;
  updatedAt: Date | null;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  phoneNumber?: string;
  jobTitle?: string;
  department?: string;
}

/** Profile fields the rules allow a user to self-update. */
export interface ProfileFields {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  phoneNumber?: string;
  jobTitle?: string;
  department?: string;
}

export function toDate(v: unknown): Date | null {
  if (v == null) return null;
  if (v instanceof Date) return v;
  const ts = v as Timestamp;
  if (typeof ts.toDate === 'function') return ts.toDate();
  return null;
}

export function parseAssignedRole(v: unknown): UserRole | '' {
  return v === 'staff' || v === 'awf' || v === 'manager' || v === 'admin' ? v : '';
}

/** Unknown legacy roles intentionally fall back to ordinary Staff. */
export function parseUserRole(v: unknown): UserRole {
  return v === 'awf' || v === 'manager' || v === 'admin' ? v : 'staff';
}

export function parseJobStatus(v: unknown): JobStatus {
  return v === 'started' || v === 'completed' ? v : 'pending';
}

export function isOverdue(job: Job, now: Date = new Date()): boolean {
  if (job.status === 'completed') return false;
  const endOfDueDay = new Date(
    job.dueDate.getFullYear(),
    job.dueDate.getMonth(),
    job.dueDate.getDate(),
    23,
    59,
    59,
    999,
  );
  return endOfDueDay.getTime() < now.getTime();
}
