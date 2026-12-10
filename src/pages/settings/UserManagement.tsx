import { useState } from 'react';
import { useAuth } from '../../context/AuthProvider';
import { useUsers } from '../../hooks/useUsers';
import { setUserStatus } from '../../services/userService';
import { useToast } from '../../components/Toast';
import { Modal } from '../../components/Modal';
import { TableRowSkeleton } from '../../components/Skeleton';
import { errorMessage } from '../../lib/format';
import { SettingsShell } from './SettingsShell';
import { roleLabel, roleScopeKey } from '../../lib/roles';
import type { AppUser, UserStatus } from '../../types';

const statusStyles: Record<UserStatus, string> = {
  pending: 'border-amber-400/35 bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300',
  active: 'border-secondary/35 bg-secondary-soft text-secondary dark:bg-emerald-950/80 dark:text-emerald-300',
  disabled: 'border-slate-300 bg-slate-200 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
  removed: 'border-danger/30 bg-danger-soft text-danger dark:bg-red-950/80 dark:text-red-300',
};

export default function UserManagement() {
  const { authUser, profile, isAdmin } = useAuth();
  const { users, loading, error } = useUsers(
    isAdmin,
    profile ? roleScopeKey(profile.uid, profile.role) : '',
  );
  const { toast } = useToast();
  const [busyUids, setBusyUids] = useState<Set<string>>(() => new Set());
  const [confirming, setConfirming] = useState<{
    user: AppUser;
    status: 'disabled' | 'removed';
    verb: string;
    label: string;
  } | null>(null);

  async function change(user: AppUser, status: UserStatus, verb: string) {
    if (busyUids.has(user.uid)) return;
    setBusyUids((prev) => new Set(prev).add(user.uid));
    try {
      await setUserStatus(user.uid, status);
      toast(`${user.name || user.email} ${verb}.`, 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setBusyUids((prev) => {
        const next = new Set(prev);
        next.delete(user.uid);
        return next;
      });
    }
  }

  function actionsFor(user: AppUser) {
    // Rules: admins can't edit other admins or themselves.
    if (user.role === 'admin' || user.uid === authUser?.uid) return null;
    const busy = busyUids.has(user.uid);
    const label = user.name || user.email;
    return (
      <div className="flex flex-wrap justify-end gap-2">
        {user.status === 'pending' && (
          <button
            type="button"
            disabled={busy}
            aria-label={`Approve ${label}`}
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={() => void change(user, 'active', 'approved')}
          >
            Approve
          </button>
        )}
        {(user.status === 'disabled' || user.status === 'removed') && (
          <button
            type="button"
            disabled={busy}
            aria-label={`Restore ${label}`}
            className="btn-secondary px-3 py-1.5 text-xs"
            onClick={() => void change(user, 'active', 'restored')}
          >
            Restore
          </button>
        )}
        {user.status === 'active' && (
          <button
            type="button"
            disabled={busy}
            aria-label={`Disable ${label}`}
            className="btn-ghost px-3 py-1.5 text-xs"
            onClick={() =>
              setConfirming({ user, status: 'disabled', verb: 'disabled', label: 'Disable' })
            }
          >
            Disable
          </button>
        )}
        {user.status !== 'removed' && (
          <button
            type="button"
            disabled={busy}
            aria-label={`Remove ${label}`}
            className="btn-danger px-3 py-1.5 text-xs"
            onClick={() =>
              setConfirming({ user, status: 'removed', verb: 'removed', label: 'Remove' })
            }
          >
            Remove
          </button>
        )}
      </div>
    );
  }

  return (
    <div data-tour="user-management">
    <SettingsShell title="User management" subtitle="Approve and manage user accounts" wide>
      {error && (
        <p className="rounded-md border border-danger/20 bg-danger-soft/70 px-3 py-2 text-sm font-medium text-danger dark:bg-red-950/40 dark:text-red-300" role="alert">
          Unable to load user accounts. Check your connection and permissions, then try again.
        </p>
      )}
      {loading ? (
        <div className="space-y-3">
          <TableRowSkeleton />
          <TableRowSkeleton />
          <TableRowSkeleton />
        </div>
      ) : (
        <ul className="space-y-3">
          {users.map((user) => (
            <li key={user.uid} className="surface surface-hover flex flex-wrap items-center justify-between gap-3 p-4">
              <div className="min-w-0">
                <p className="truncate font-semibold">
                  {user.name || user.email}
                  {user.uid === authUser?.uid && (
                    <span className="ml-2 text-xs font-normal text-slate-400">(you)</span>
                  )}
                </p>
                <p className="truncate text-sm text-slate-500 dark:text-slate-400">{user.email}</p>
                <div className="mt-1 flex items-center gap-2">
                  <span className="text-xs font-medium text-primary dark:text-indigo-300">{roleLabel(user.role)}</span>
                  <span className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold capitalize ${statusStyles[user.status]}`}>
                    {user.status}
                  </span>
                </div>
              </div>
              {actionsFor(user)}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-slate-500 dark:text-slate-400">
        Roles can only be changed in the Firebase Console; the app never writes roles.
      </p>
      <Modal
        open={confirming !== null}
        title={confirming ? `${confirming.label} account?` : ''}
        onClose={() => {
          if (confirming && busyUids.has(confirming.user.uid)) return;
          setConfirming(null);
        }}
      >
        {confirming && (
          <div className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {confirming.status === 'removed'
                ? `Remove ${confirming.user.name || confirming.user.email} from GENR8 Pipeline? Their access will be revoked immediately until restored by an admin.`
                : `Disable ${confirming.user.name || confirming.user.email}? They will lose access until restored by an admin.`}
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-ghost"
                disabled={busyUids.has(confirming.user.uid)}
                onClick={() => setConfirming(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={confirming.status === 'removed' ? 'btn-danger' : 'btn-primary'}
                disabled={busyUids.has(confirming.user.uid)}
                onClick={async () => {
                  const target = confirming;
                  await change(target.user, target.status, target.verb);
                  setConfirming(null);
                }}
              >
                {confirming.label}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </SettingsShell>
    </div>
  );
}
