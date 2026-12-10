import {
  collection,
  doc,
  setDoc,
  deleteDoc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  orderBy,
  where,
  runTransaction,
  serverTimestamp,
  deleteField,
  Timestamp,
  type DocumentReference,
  type Unsubscribe,
} from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  canAssignRole,
  canSelfStartUnassigned,
  isManagerOrAdminRole,
} from '../lib/roles';
import {
  collaboratorsRequireAwf,
  resolveNewJobIsAwf,
} from '../lib/jobPermissions';
import {
  normalizeJobQuantity,
  parseJobCategory,
  validateJobQuantity,
} from '../lib/jobCategories';
import {
  materialsConsumed,
  parseJobTags,
  resolveJobTags,
} from '../lib/jobTags';
import { inventoryCol } from './inventoryService';
import { isSameCalendarDate } from '../lib/format';
import { resolvedCompletedQuantity, validateCompletedQuantity } from '../lib/jobProgress';
import {
  autoCompletionTime,
  isDueForAutoCompletion,
  jobCompletionBlockers,
} from '../lib/jobCompletion';
import { jobOrderNumber, orderNumberFromDocumentId } from '../lib/jobOrderNumber';
import {
  applySectionProgressUpdates,
  clampSectionProgress,
  clearRemovedCollaborators,
  mergeJobSections,
  parseJobSections,
  resetJobSections,
  sectionRequiredMessage,
  sectionsToFirestore,
  validateJobSections,
  validateSectionAssignments,
} from '../lib/jobSections';
import {
  parseAssignedRole,
  parseJobStatus,
  parseUserRole,
  toDate,
  type Job,
  type JobCategory,
  type JobCollaborator,
  type JobSection,
  type JobTag,
  type UserRole,
} from '../types';
import { actorDisplayName } from '../lib/userName';

export interface Actor {
  uid: string;
  firstName: string;
  displayName?: string;
  email: string;
}

// Lives with the other name helpers so pages can use it without loading this
// module's Firestore references.
export { actorDisplayName };

/** Caller identity as stored in their live /users doc — rules verify these exactly. */
export interface Assigner {
  uid: string;
  name: string;
  role: UserRole;
}

/** Assignment target, snapshotted from the picked /users doc. */
export interface AssignTarget {
  uid: string;
  name: string;
  role: UserRole;
}

const jobsCol = collection(db, 'jobs');

function parseCollaboratorRole(value: unknown): UserRole {
  return parseUserRole(value);
}

function parseCollaborators(data: Record<string, unknown>): JobCollaborator[] {
  const collaborators = Array.isArray(data.collaborators)
    ? data.collaborators
        .map((value) => {
          const c = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
          return {
            uid: typeof c.uid === 'string' ? c.uid : '',
            name: typeof c.name === 'string' ? c.name : '',
            role: parseCollaboratorRole(c.role),
          };
        })
        .filter((c) => c.uid.trim().length > 0)
    : [];

  if (collaborators.length > 0) return dedupeCollaborators(collaborators);

  const legacyUid = typeof data.assignedToUid === 'string' ? data.assignedToUid : '';
  if (!legacyUid) return [];
  return [
    {
      uid: legacyUid,
      name: typeof data.assignedToName === 'string' ? data.assignedToName : '',
      role: parseCollaboratorRole(data.assignedToRole),
    },
  ];
}

function parseCollaboratorUids(
  data: Record<string, unknown>,
  collaborators: JobCollaborator[],
): string[] {
  const uids = Array.isArray(data.collaboratorUids)
    ? data.collaboratorUids.filter((uid): uid is string => typeof uid === 'string' && uid.trim().length > 0)
    : [];
  const legacyUid = typeof data.assignedToUid === 'string' ? data.assignedToUid.trim() : '';
  return Array.from(new Set([
    ...uids,
    ...collaborators.map((collaborator) => collaborator.uid),
    ...(legacyUid ? [legacyUid] : []),
  ]));
}

export function dedupeCollaborators(collaborators: readonly AssignTarget[]): JobCollaborator[] {
  const seen = new Set<string>();
  const unique: JobCollaborator[] = [];
  for (const collaborator of collaborators) {
    const uid = collaborator.uid.trim();
    if (!uid || seen.has(uid)) continue;
    seen.add(uid);
    unique.push({
      uid,
      name: collaborator.name.trim() || 'User',
      role: collaborator.role,
    });
  }
  return unique;
}

export function parseJob(id: string, data: Record<string, unknown>): Job {
  const collaborators = parseCollaborators(data);
  const status = parseJobStatus(data.status);
  const quantity = typeof data.quantity === 'number' ? data.quantity : 0;
  return {
    id,
    orderNumber: jobOrderNumber(data.orderNumber, id),
    name: typeof data.name === 'string' ? data.name : '',
    customer: typeof data.customer === 'string' ? data.customer : '',
    quantity,
    completedQuantity: resolvedCompletedQuantity(data.completedQuantity, quantity, status),
    dueDate: toDate(data.dueDate) ?? new Date(),
    status,
    category: parseJobCategory(data.category),
    repairProcesses: parseJobSections(data.repairProcesses),
    tags: resolveJobTags(data),
    isAwf: data.isAwf === true,
    createdByUid: (data.createdByUid as string) ?? '',
    createdByName: (data.createdByName as string) ?? '',
    createdByEmail: (data.createdByEmail as string) ?? '',
    assignedToUid: (data.assignedToUid as string) ?? '',
    assignedToName: (data.assignedToName as string) ?? '',
    assignedToRole: parseAssignedRole(data.assignedToRole),
    assignedByUid: (data.assignedByUid as string) ?? '',
    assignedByName: (data.assignedByName as string) ?? '',
    assignedAt: toDate(data.assignedAt),
    collaborators,
    collaboratorUids: parseCollaboratorUids(data, collaborators),
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
    startedAt: toDate(data.startedAt),
    completedAt: toDate(data.completedAt),
    completedByUid: (data.completedByUid as string) ?? '',
    completedByName: (data.completedByName as string) ?? '',
    autoCompleted: data.autoCompleted === true,
    updatedByUid: (data.updatedByUid as string) ?? '',
    updatedByName: (data.updatedByName as string) ?? '',
    dueDateChangeNote: typeof data.dueDateChangeNote === 'string' ? data.dueDateChangeNote : '',
    previousDueDate: toDate(data.previousDueDate),
    dueDateChangedAt: toDate(data.dueDateChangedAt),
    dueDateChangedByUid: (data.dueDateChangedByUid as string) ?? '',
    dueDateChangedByName: (data.dueDateChangedByName as string) ?? '',
  };
}

export function jobsQueryForRole(role: UserRole) {
  return role === 'awf'
    ? query(jobsCol, where('isAwf', '==', true), orderBy('dueDate', 'asc'))
    : query(jobsCol, orderBy('dueDate', 'asc'));
}

export function watchJobs(
  role: UserRole,
  onJobs: (jobs: Job[]) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  return onSnapshot(
    jobsQueryForRole(role),
    (snap) => onJobs(snap.docs.map((d) => parseJob(d.id, d.data()))),
    onError,
  );
}

export interface JobInput {
  name: string;
  customer: string;
  quantity: number;
  dueDate: Date;
  category: JobCategory;
  /** Tags the job is saved with. Always written, even empty, so the stored
   *  document stops depending on the legacy name match. */
  tags?: JobTag[];
  isAwf?: boolean;
  /** Section names, one per line in the form. Percentages are never entered
   *  here — every new section starts at 0%, unassigned, and moves through the
   *  section-progress dialog. Required for every category. */
  sectionNames?: string[];
}

/** Builds the stored section list for a save and rejects a job that would be
 *  left without one. Names carried over from `existing` keep their percentage
 *  and their assigned collaborator. */
function resolveJobSections(
  category: JobCategory,
  existing: readonly JobSection[],
  names: readonly string[],
): JobSection[] {
  const sections = mergeJobSections(existing, names);
  const error = validateJobSections(category, sections);
  if (error) throw new Error(error);
  return sections;
}

/** Service-layer guard mirroring the client form: quantity must satisfy the
 *  category's centralized config even for manually crafted requests. */
function assertValidJobQuantity(category: JobCategory, quantity: number): number {
  const normalized = normalizeJobQuantity(category, quantity);
  const error = validateJobQuantity(category, normalized);
  if (error) throw new Error(error);
  return normalized;
}

/** All active roles may create jobs. AWF creators are always classified AWF;
 *  only manager/admin requests may opt another new job into that pipeline.
 *
 *  The document reference is generated up front so the job's permanent order
 *  number can be derived from its own ID before the first write. No later
 *  update rewrites orderNumber. */
export async function addJob(
  actor: Actor,
  self: Assigner,
  input: JobInput,
): Promise<void> {
  const name = input.name.trim();
  const customer = input.customer.trim();
  if (!name) throw new Error('Job name is required.');
  if (!customer) throw new Error('Customer name is required.');
  const byName = actorDisplayName(actor);
  const quantity = assertValidJobQuantity(input.category, input.quantity);
  const sections = resolveJobSections(input.category, [], input.sectionNames ?? []);
  const ref = doc(jobsCol);
  await setDoc(ref, {
    orderNumber: orderNumberFromDocumentId(ref.id),
    name,
    customer,
    quantity,
    completedQuantity: 0,
    dueDate: Timestamp.fromDate(input.dueDate),
    status: 'pending',
    category: input.category,
    tags: parseJobTags(input.tags ?? []),
    repairProcesses: sectionsToFirestore(sections),
    isAwf: resolveNewJobIsAwf(self.role, input.isAwf),
    createdByUid: actor.uid,
    createdByName: byName,
    createdByEmail: actor.email,
    assignedToUid: '',
    assignedToName: '',
    assignedToRole: '',
    collaborators: [],
    collaboratorUids: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: byName,
  });
}

/** Transactional claim — fails if someone else grabbed the job first.
 *  An unassigned job is atomically self-assigned; a job already assigned
 *  to the caller starts without touching its assignment audit trail. */
export async function startJob(actor: Actor, self: Assigner, jobId: string): Promise<void> {
  const ref = doc(db, 'jobs', jobId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    if (parseJobStatus(data.status) !== 'pending') {
      throw new Error('Someone else already started this job.');
    }
    const collaborators = parseCollaborators(data);
    const collaboratorUids = parseCollaboratorUids(data, collaborators);
    const hasCollaborators = collaboratorUids.length > 0;
    if (hasCollaborators && !collaboratorUids.includes(actor.uid)) {
      throw new Error('This job is assigned to someone else.');
    }
    if (!hasCollaborators && !canSelfStartUnassigned(self.role)) {
      throw new Error('Managers must assign Staff or AWF Staff before starting this job.');
    }
    const byName = actorDisplayName(actor);
    const patch: Record<string, unknown> = {
      status: 'started',
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: byName,
    };
    if (!hasCollaborators) {
      const selfCollaborator = { uid: self.uid, name: self.name, role: self.role };
      patch.assignedToUid = self.uid;
      patch.assignedToName = self.name;
      patch.assignedToRole = self.role;
      patch.collaborators = [selfCollaborator];
      patch.collaboratorUids = [self.uid];
      patch.assignedByUid = actor.uid;
      patch.assignedByName = byName;
      patch.assignedAt = serverTimestamp();
      if (self.role === 'awf') patch.isAwf = true;
      // Claim any unassigned sections for the self-starting worker so they can
      // move section progress and complete the job without needing a manager.
      const storedSections = parseJobSections(data.repairProcesses);
      if (storedSections.length > 0) {
        patch.repairProcesses = sectionsToFirestore(
          storedSections.map((section) =>
            section.collaboratorUid ? section : { ...section, collaboratorUid: self.uid },
          ),
        );
      }
    }
    tx.update(ref, patch);
  });
}

/** Manager/admin: assign one or more collaborators to a pending/in-progress
 *  job. Saving any AWF collaborator permanently promotes the job to AWF.
 *  Runs in a transaction so concurrent section progress is preserved and
 *  completed jobs are never modified. */
export async function assignJob(
  actor: Actor,
  self: Assigner,
  jobId: string,
  targets: AssignTarget[],
  sections?: readonly JobSection[],
): Promise<void> {
  if (!isManagerOrAdminRole(self.role)) {
    throw new Error('Only managers and admins can change collaborators.');
  }
  const collaborators = dedupeCollaborators(targets);
  if (collaborators.length === 0) throw new Error('Add at least one collaborator.');
  if (collaborators.some((collaborator) => !canAssignRole(self.role, collaborator.role))) {
    throw new Error('Your role cannot assign one or more selected collaborators.');
  }
  const [primary] = collaborators;
  const collaboratorUids = collaborators.map((c) => c.uid);
  // Section ownership travels with the assignment: every section must belong to
  // someone who is still on the job after this save.
  if (sections && sections.length > 0) {
    const assignmentError = validateSectionAssignments(sections, collaboratorUids);
    if (assignmentError) throw new Error(assignmentError);
  }
  const byName = actorDisplayName(actor);
  const ref = doc(db, 'jobs', jobId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    if (parseJobStatus(data.status) === 'completed') {
      throw new Error('Completed jobs cannot be reassigned.');
    }

    const patch: Record<string, unknown> = {
      assignedToUid: primary.uid,
      assignedToName: primary.name,
      assignedToRole: primary.role,
      collaborators,
      collaboratorUids,
      assignedByUid: actor.uid,
      assignedByName: byName,
      assignedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: byName,
    };

    const storedSections = parseJobSections(data.repairProcesses);
    if (sections && sections.length > 0) {
      // Preserve live section percentages while applying the new owners.
      const liveProgressByName = new Map(
        storedSections.map((s) => [s.name.trim().toLowerCase(), s.progress]),
      );
      const merged = sections.map((s) => ({
        ...s,
        progress: liveProgressByName.get(s.name.trim().toLowerCase()) ?? s.progress,
      }));
      patch.repairProcesses = sectionsToFirestore(merged);
    } else if (storedSections.length > 0) {
      const cleaned = clearRemovedCollaborators(storedSections, collaboratorUids);
      const changed = cleaned.some(
        (s, i) => s.collaboratorUid !== storedSections[i]?.collaboratorUid,
      );
      if (changed) {
        patch.repairProcesses = sectionsToFirestore(cleaned);
      }
    }

    if (collaboratorsRequireAwf(collaborators)) patch.isAwf = true;
    tx.update(ref, patch);
  });
}

/** Manager/admin: clear assignment/collaborators on a pending job. Rules
 *  remain the source of truth; the transaction reads live section progress so
 *  nothing is lost. */
export async function unassignJob(
  actor: Actor,
  jobId: string,
  sections: readonly JobSection[] = [],
): Promise<void> {
  const byName = actorDisplayName(actor);
  const ref = doc(db, 'jobs', jobId);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    if (parseJobStatus(data.status) !== 'pending') {
      throw new Error('Only pending jobs can be unassigned.');
    }
    const storedSections = parseJobSections(data.repairProcesses);
    const sourceSections = storedSections.length > 0 ? storedSections : sections;
    const unassignedSections = clearRemovedCollaborators(sourceSections, []);
    tx.update(ref, {
      ...(unassignedSections.length > 0
        ? { repairProcesses: sectionsToFirestore(unassignedSections) }
        : {}),
      assignedToUid: '',
      assignedToName: '',
      assignedToRole: '',
      collaborators: [],
      collaboratorUids: [],
      assignedByUid: deleteField(),
      assignedByName: deleteField(),
      assignedAt: deleteField(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: byName,
    });
  });
}

function normalizeMaterialKey(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizedName(data: Record<string, unknown>): string {
  return typeof data.name === 'string' ? normalizeMaterialKey(data.name) : '';
}

function indexInventoryRefs(
  docs: readonly { ref: DocumentReference; data: () => Record<string, unknown> }[],
): Map<string, DocumentReference | 'ambiguous'> {
  const map = new Map<string, DocumentReference | 'ambiguous'>();
  for (const d of docs) {
    const key = normalizedName(d.data());
    if (!key) continue;
    map.set(key, map.has(key) ? 'ambiguous' : d.ref);
  }
  return map;
}

function storedQuantity(data: Record<string, unknown>): number {
  return typeof data.quantity === 'number' ? data.quantity : 0;
}

function storedTotalQuantity(data: Record<string, unknown>): number {
  return typeof data.totalQuantity === 'number' ? data.totalQuantity : 0;
}

const JOB_NOT_FINISHED_MESSAGE = 'This job is not finished yet:';

/** Marks the job completed once every unit and section is done, deducting whatever the job's tags consume in the
 *  same transaction — see src/lib/jobTags.ts for the rules.
 *
 *  Queries (per-tag completed totals, inventory lookup by name) run before the
 *  transaction because the web SDK can't query inside one; the transaction
 *  re-reads the job and each material, so a lost race surfaces as a retry or a
 *  clean error rather than a double deduction on this job. */
export async function completeJob(actor: Actor, self: Assigner, jobId: string): Promise<void> {
  return completeJobAs(actor, self, jobId, null);
}

export const AWF_STOCK_COMPLETION_MESSAGE =
  'This job uses stock, so staff, a manager or an admin must complete it.';

export const NOT_DUE_FOR_AUTO_COMPLETION_MESSAGE =
  'This job was updated today, so it is not due to auto-complete.';

/** The end-of-day sweep's completion: the same gate and stock deduction as
 *  completeJob, but only once the day the work was finished has ended (see
 *  isDueForAutoCompletion). It is dated to the end of that day and credited
 *  to whoever made the job's last update, so on-time figures and per-person
 *  counts do not depend on when a client happened to sweep. */
export async function autoCompleteJob(
  actor: Actor,
  self: Assigner,
  jobId: string,
  now: Date = new Date(),
): Promise<void> {
  return completeJobAs(actor, self, jobId, now);
}

async function completeJobAs(
  actor: Actor,
  self: Assigner,
  jobId: string,
  autoCompleteAsOf: Date | null,
): Promise<void> {
  const jobRef = doc(db, 'jobs', jobId);
  const byName = actorDisplayName(actor);

  const initial = await getDoc(jobRef);
  if (!initial.exists()) throw new Error('This job no longer exists.');

  // Only a tagged job can move stock, so only a tagged job pays for reading
  // the completed jobs and inventory. Both reads are denied to AWF accounts,
  // which must still be able to complete untagged jobs (as in the Flutter
  // app).
  const consumesStock = resolveJobTags(initial.data()).length > 0;
  if (consumesStock && self.role === 'awf') {
    throw new Error(AWF_STOCK_COMPLETION_MESSAGE);
  }
  const [completedSnap, inventorySnap] = consumesStock
    ? await Promise.all([
        getDocs(query(jobsCol, where('status', '==', 'completed'))),
        getDocs(inventoryCol),
      ])
    : [null, null];

  // The shop's running completed total for a tag, which per-batch rules count
  // boundaries against. Documents written before tags existed contribute
  // through resolveJobTags, so history is not lost and the next Lamina sheet
  // still falls where it always would have.
  const previousCompleted = (tag: JobTag): number =>
    (completedSnap?.docs ?? [])
      .filter((d) => d.id !== jobId && resolveJobTags(d.data()).includes(tag))
      .reduce((sum, d) => sum + storedQuantity(d.data()), 0);

  const materialRefs = indexInventoryRefs(inventorySnap?.docs ?? []);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(jobRef);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    if (parseJobStatus(data.status) !== 'started') {
      throw new Error('Only started jobs can be completed.');
    }
    const collaborators = parseCollaborators(data);
    const collaboratorUids = parseCollaboratorUids(data, collaborators);
    const canComplete =
      collaboratorUids.includes(actor.uid) || self.role === 'manager' || self.role === 'admin';
    if (!canComplete) {
      throw new Error('Only a collaborator, manager, or admin can complete this job.');
    }

    const quantity = storedQuantity(data);

    // The freshly read job, not the card the user clicked, decides whether the
    // work is finished. The Firestore rules enforce the same gate.
    const blockers = jobCompletionBlockers({
      category: parseJobCategory(data.category),
      quantity,
      completedQuantity: resolvedCompletedQuantity(data.completedQuantity, quantity, 'started'),
      repairProcesses: parseJobSections(data.repairProcesses),
    });
    if (blockers.length > 0) {
      throw new Error(`${JOB_NOT_FINISHED_MESSAGE} ${blockers.join('; ')}.`);
    }

    const lastUpdatedAt = toDate(data.updatedAt);
    if (
      autoCompleteAsOf &&
      !isDueForAutoCompletion(
        {
          status: 'started',
          updatedAt: lastUpdatedAt,
          category: parseJobCategory(data.category),
          quantity,
          completedQuantity: resolvedCompletedQuantity(data.completedQuantity, quantity, 'started'),
          repairProcesses: parseJobSections(data.repairProcesses),
        },
        autoCompleteAsOf,
      )
    ) {
      throw new Error(NOT_DUE_FOR_AUTO_COMPLETION_MESSAGE);
    }

    // Every material is read and checked before anything is written: a
    // transaction cannot read after a write, and a job that cannot pay for all
    // of its materials must not be left having spent some of them.
    const liveTags = resolveJobTags(data);
    if (liveTags.length > 0 && !consumesStock) {
      throw new Error('This job was tagged while it was being completed. Try again.');
    }
    const deductions: Array<{ ref: DocumentReference; remaining: number }> = [];
    const demands = materialsConsumed(liveTags, quantity, previousCompleted);
    for (const demand of demands) {
      const ref = materialRefs.get(normalizeMaterialKey(demand.material));
      if (ref === 'ambiguous') {
        throw new Error(
          `Multiple “${demand.material}” entries exist in inventory; resolve duplicates before completing.`,
        );
      }
      if (!ref) {
        throw new Error(`No “${demand.material}” material found in inventory.`);
      }
      const materialSnap = await tx.get(ref);
      if (!materialSnap.exists()) {
        throw new Error(`No “${demand.material}” material found in inventory.`);
      }
      const inStock = storedQuantity(materialSnap.data() ?? {});
      if (inStock < demand.units) {
        throw new Error(
          `Not enough ${demand.material} in stock (need ${demand.units}, have ${inStock}).`,
        );
      }
      deductions.push({ ref, remaining: inStock - demand.units });
    }

    for (const deduction of deductions) {
      tx.update(deduction.ref, {
        quantity: deduction.remaining,
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: byName,
      });
    }

    // An auto-completion credits whoever finished the work; a legacy job with
    // no recorded updater falls back to the caller.
    const finisherUid = typeof data.updatedByUid === 'string' ? data.updatedByUid.trim() : '';
    const finisherName =
      typeof data.updatedByName === 'string' ? data.updatedByName.trim() : '';
    const creditFinisher = autoCompleteAsOf !== null && finisherUid !== '';

    tx.update(jobRef, {
      status: 'completed',
      // Equal to the stored count for every category that counts units;
      // software development jobs record their single deliverable. Sections
      // are already at 100% and are left exactly as stored: the rules refuse
      // a completing write that touches them.
      completedQuantity: quantity,
      completedAt:
        autoCompleteAsOf && lastUpdatedAt
          ? Timestamp.fromDate(autoCompletionTime(lastUpdatedAt))
          : serverTimestamp(),
      completedByUid: creditFinisher ? finisherUid : actor.uid,
      completedByName: creditFinisher ? finisherName || byName : byName,
      ...(autoCompleteAsOf
        ? { autoCompleted: true }
        : data.autoCompleted === true
          ? { autoCompleted: deleteField() }
          : {}),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: byName,
    });
  });
}

/** Manager/admin: send a completed job back into the pipeline. This is the
 *  only supported completed → pending transition; anything else is rejected.
 *
 *  A restored job keeps its section names and starts them over at 0%, matching
 *  the reset completed quantity. Because restoring also clears the team, every
 *  section returns to unassigned.
 *
 *  Restoring also puts back whatever the completion consumed, so a job that is
 *  restored and completed again is paid for once rather than twice. The refund
 *  is recomputed from the rule table rather than recorded on the job: nothing
 *  new has to be stored (and no security rule has to learn a new field), and
 *  the shop's books stay true to "one Lamina per 50 pins completed" however
 *  many other jobs have been completed in the meantime. `previousCompleted`
 *  excludes this job, exactly as it did on the way in, so the expression below
 *  is the one that produced the deduction and a complete → restore round trip
 *  with nothing else moving returns precisely what it took. */
export async function restoreJob(actor: Actor, jobId: string): Promise<void> {
  const byName = actorDisplayName(actor);
  const ref = doc(db, 'jobs', jobId);

  const initial = await getDoc(ref);
  if (!initial.exists()) throw new Error('This job no longer exists.');
  const refundsStock = resolveJobTags(initial.data()).length > 0;

  const [completedSnap, inventorySnap] = refundsStock
    ? await Promise.all([
        getDocs(query(jobsCol, where('status', '==', 'completed'))),
        getDocs(inventoryCol),
      ])
    : [null, null];

  const previousCompleted = (tag: JobTag): number =>
    (completedSnap?.docs ?? [])
      .filter((d) => d.id !== jobId && resolveJobTags(d.data()).includes(tag))
      .reduce((sum, d) => sum + storedQuantity(d.data()), 0);

  const materialRefs = indexInventoryRefs(inventorySnap?.docs ?? []);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    if (parseJobStatus(data.status) !== 'completed') {
      throw new Error('Only completed jobs can be restored.');
    }

    const liveTags = resolveJobTags(data);
    if (liveTags.length > 0 && !refundsStock) {
      throw new Error('This job changed while it was being restored. Try again.');
    }

    // Every material is read before anything is written, for the same reason
    // completing one is: a transaction cannot read after a write, and a
    // restore that cannot return all of its stock must not return part of it
    // and leave the job pending with the books half-corrected.
    const refunds: Array<{
      ref: DocumentReference;
      restored: number;
      nextTotal?: number;
    }> = [];
    for (const demand of materialsConsumed(liveTags, storedQuantity(data), previousCompleted)) {
      const materialRef = materialRefs.get(normalizeMaterialKey(demand.material));
      if (materialRef === 'ambiguous') {
        throw new Error(
          `Multiple “${demand.material}” entries exist in inventory; resolve duplicates before restoring.`,
        );
      }
      if (!materialRef) {
        throw new Error(
          `No “${demand.material}” material found in inventory to return its stock to.`,
        );
      }
      const materialSnap = await tx.get(materialRef);
      if (!materialSnap.exists()) {
        throw new Error(
          `No “${demand.material}” material found in inventory to return its stock to.`,
        );
      }
      const materialData = materialSnap.data() ?? {};
      const restored = storedQuantity(materialData) + demand.units;
      const total = storedTotalQuantity(materialData);
      refunds.push({
        ref: materialRef,
        restored,
        ...(total > 0 && restored > total ? { nextTotal: restored } : {}),
      });
    }

    for (const refund of refunds) {
      tx.update(refund.ref, {
        quantity: refund.restored,
        ...(refund.nextTotal !== undefined ? { totalQuantity: refund.nextTotal } : {}),
        updatedAt: serverTimestamp(),
        updatedByUid: actor.uid,
        updatedByName: byName,
      });
    }

    // Sections keep their names but lose their owners along with the team,
    // and start over at 0% to match the reset completed quantity.
    const sections = clearRemovedCollaborators(parseJobSections(data.repairProcesses), []);
    tx.update(ref, {
      status: 'pending',
      completedQuantity: 0,
      ...(sections.length > 0
        ? { repairProcesses: sectionsToFirestore(resetJobSections(sections)) }
        : {}),
      assignedToUid: '',
      assignedToName: '',
      assignedToRole: '',
      collaborators: [],
      collaboratorUids: [],
      assignedByUid: deleteField(),
      assignedByName: deleteField(),
      assignedAt: deleteField(),
      startedAt: deleteField(),
      completedAt: deleteField(),
      autoCompleted: deleteField(),
      completedByUid: deleteField(),
      completedByName: deleteField(),
      updatedAt: serverTimestamp(),
      updatedByUid: actor.uid,
      updatedByName: byName,
    });
  });
}

export interface JobEdit {
  name?: string;
  customer?: string;
  quantity?: number;
  dueDate?: Date;
  category?: JobCategory;
  /** Tags as they should stand after the edit; omit to leave them alone. */
  tags?: JobTag[];
  isAwf?: boolean;
  /** Required explanation captured when the due date's calendar day changes. */
  dueDateChangeNote?: string;
  /** Section names as they should stand after the edit. Percentages and
   *  assigned collaborators are carried over from the stored job by name; omit
   *  to leave the list alone. */
  sectionNames?: string[];
}

/** Manager/admin: edit core fields and, when supplied, the persistent AWF
 *  classification. Never touches createdBy* / createdAt.
 *
 *  A due-date or quantity/category edit re-reads the job in a transaction so
 *  the change is validated against the latest stored document, not stale client
 *  data. Deadlines are compared by calendar day: a genuine change must carry a
 *  non-empty reason and is persisted with a full audit trail
 *  (previousDueDate / dueDateChangedAt / dueDateChangedByUid / …); re-selecting
 *  the same day (or editing other fields) leaves that trail untouched. */
export async function editJob(
  actor: Actor,
  self: Assigner,
  jobId: string,
  edit: JobEdit,
): Promise<void> {
  if (!isManagerOrAdminRole(self.role)) {
    throw new Error('Only managers and admins can edit jobs.');
  }
  const byName = actorDisplayName(actor);
  const basePatch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
    updatedByUid: actor.uid,
    updatedByName: byName,
  };
  if (edit.name !== undefined) {
    const name = edit.name.trim();
    if (!name) throw new Error('Job name is required.');
    basePatch.name = name;
  }
  if (edit.customer !== undefined) {
    const customer = edit.customer.trim();
    if (!customer) throw new Error('Customer name is required.');
    basePatch.customer = customer;
  }
  if (edit.category !== undefined) basePatch.category = edit.category;
  if (edit.tags !== undefined) basePatch.tags = parseJobTags(edit.tags);
  if (edit.isAwf !== undefined) basePatch.isAwf = edit.isAwf;

  const editsDueDate = edit.dueDate !== undefined;
  const touchesQuantity = edit.quantity !== undefined || edit.category !== undefined;
  const touchesSections = edit.sectionNames !== undefined;

  const ref = doc(db, 'jobs', jobId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    if (parseJobStatus(data.status) === 'completed') {
      throw new Error('Completed jobs cannot be edited.');
    }
    if (edit.isAwf === false) {
      const collaborators = parseCollaborators(data);
      if (collaboratorsRequireAwf(collaborators)) {
        throw new Error('Remove AWF collaborators before removing the AWF tag.');
      }
    }

    // Build a fresh patch inside the transaction callback so retries never
    // carry over mutations from a superseded attempt.
    const txPatch: Record<string, unknown> = { ...basePatch };

    // Quantity/category edits validate the effective pair against the
    // centralized config. Legacy over-limit records stay readable and accept
    // non-quantity updates, but must comply once edited here.
    if (touchesQuantity) {
      const category = edit.category ?? parseJobCategory(data.category);
      const quantity =
        edit.quantity ?? (typeof data.quantity === 'number' ? data.quantity : 0);
      const nextQuantity = assertValidJobQuantity(category, quantity);
      const storedCompleted = resolvedCompletedQuantity(
        data.completedQuantity,
        typeof data.quantity === 'number' ? data.quantity : 0,
        parseJobStatus(data.status),
      );
      if (nextQuantity < storedCompleted) {
        throw new Error('The total quantity cannot be less than the completed quantity.');
      }
      txPatch.quantity = nextQuantity;
    }

    // Sections are merged against the stored list so an unchanged name keeps
    // its percentage and its assigned collaborator, a new name starts at 0%
    // unassigned, and a dropped name leaves Firestore. Changing the job's
    // category only changes the wording, never the list.
    if (touchesSections) {
      const category = edit.category ?? parseJobCategory(data.category);
      const stored = parseJobSections(data.repairProcesses);
      txPatch.repairProcesses = sectionsToFirestore(
        resolveJobSections(category, stored, edit.sectionNames ?? []),
      );
    }

    // Compare against the freshly-read deadline by calendar day. dueDate (and
    // its audit trail) is only rewritten when the day genuinely changes, so a
    // same-day edit never disturbs the stored deadline or its history.
    if (editsDueDate) {
      const storedDueDate = toDate(data.dueDate);
      const dueDateChanged =
        !storedDueDate || !isSameCalendarDate(storedDueDate, edit.dueDate!);
      if (dueDateChanged) {
        const note = (edit.dueDateChangeNote ?? '').trim();
        if (!note) throw new Error('Add a reason for changing the deadline.');
        txPatch.dueDate = Timestamp.fromDate(edit.dueDate!);
        if (data.dueDate != null) {
          txPatch.previousDueDate = data.dueDate;
        }
        txPatch.dueDateChangeNote = note;
        txPatch.dueDateChangedAt = serverTimestamp();
        txPatch.dueDateChangedByUid = actor.uid;
        txPatch.dueDateChangedByName = byName;
      }
    }

    tx.update(ref, txPatch);
  });
}

export interface UpdateJobProgressInput {
  jobId: string;
  completedQuantity: number;
  currentUser: Actor & { role: UserRole };
}

/** Progress-only transaction. The server rules remain the final authority; these
 * checks provide immediate feedback and protect against stale card data. */
export async function updateJobProgress({
  jobId,
  completedQuantity,
  currentUser,
}: UpdateJobProgressInput): Promise<void> {
  const ref = doc(db, 'jobs', jobId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    const status = parseJobStatus(data.status);
    if (status !== 'pending' && status !== 'started') {
      throw new Error('Completed jobs cannot have their progress updated.');
    }
    const collaborators = parseCollaborators(data);
    const collaboratorUids = parseCollaboratorUids(data, collaborators);
    if (!collaboratorUids.includes(currentUser.uid) && !isManagerOrAdminRole(currentUser.role)) {
      throw new Error('Only a collaborator, manager, or admin can update progress.');
    }
    const quantity = typeof data.quantity === 'number' ? data.quantity : 0;
    const validationError = validateCompletedQuantity(completedQuantity, quantity);
    if (validationError) throw new Error(validationError);
    tx.update(ref, {
      completedQuantity,
      updatedAt: serverTimestamp(),
      updatedByUid: currentUser.uid,
      updatedByName: actorDisplayName(currentUser),
    });
  });
}

export interface UpdateSectionProgressInput {
  jobId: string;
  sections: readonly JobSection[];
  currentUser: Actor & { role: UserRole };
}

export const SECTION_NAMES_LOCKED_MESSAGE = 'Job sections cannot be changed here.';
export const SECTION_OWNERS_LOCKED_MESSAGE = 'Section assignments cannot be changed here.';
export const FOREIGN_SECTION_MESSAGE =
  'You can only update progress for sections assigned to you.';

/** Section-progress transaction, shared by every job category. Each section
 *  carries its own percentage, so the whole array is rewritten from the
 *  freshly-read stored definitions — a stale dialog can never reintroduce a
 *  renamed or removed section, nor rewrite who owns one.
 *
 *  Managers and admins may move any section. Everyone else must be a
 *  collaborator on the job and may only move sections assigned to their own
 *  UID: a submission that renames a section, reassigns one, or nudges someone
 *  else's percentage is rejected outright rather than silently dropped. The
 *  server rules stay authoritative. */
export async function updateSectionProgress({
  jobId,
  sections,
  currentUser,
}: UpdateSectionProgressInput): Promise<void> {
  if (sections.length === 0) {
    throw new Error('At least one section is required.');
  }
  const ref = doc(db, 'jobs', jobId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('This job no longer exists.');
    const data = snap.data();
    const status = parseJobStatus(data.status);
    if (status !== 'pending' && status !== 'started') {
      throw new Error('Completed jobs cannot have their section progress updated.');
    }
    const collaborators = parseCollaborators(data);
    const collaboratorUids = parseCollaboratorUids(data, collaborators);
    const isManager = isManagerOrAdminRole(currentUser.role);
    if (!collaboratorUids.includes(currentUser.uid) && !isManager) {
      throw new Error('Only a collaborator, manager, or admin can update section progress.');
    }
    const stored = parseJobSections(data.repairProcesses);

    if (!isManager) {
      const storedByName = new Map(
        stored.map((section) => [section.name.trim().toLowerCase(), section]),
      );
      for (const section of sections) {
        const existing = storedByName.get(section.name.trim().toLowerCase());
        if (!existing) throw new Error(SECTION_NAMES_LOCKED_MESSAGE);
        if (section.collaboratorUid.trim() !== existing.collaboratorUid) {
          throw new Error(SECTION_OWNERS_LOCKED_MESSAGE);
        }
        if (
          existing.collaboratorUid !== currentUser.uid &&
          clampSectionProgress(section.progress) !== existing.progress
        ) {
          throw new Error(FOREIGN_SECTION_MESSAGE);
        }
      }
    }

    const updated = applySectionProgressUpdates(stored, sections);
    if (updated.length === 0) throw new Error(sectionRequiredMessage(parseJobCategory(data.category)));
    tx.update(ref, {
      repairProcesses: sectionsToFirestore(updated),
      updatedAt: serverTimestamp(),
      updatedByUid: currentUser.uid,
      updatedByName: actorDisplayName(currentUser),
    });
  });
}

/** Admin only. */
export async function deleteJob(jobId: string): Promise<void> {
  await deleteDoc(doc(db, 'jobs', jobId));
}
