import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from '../context/AuthProvider';
import { signOut } from '../services/authService';
import { useAppearance } from '../context/AppearanceProvider';
import { useToast } from './Toast';
import { errorMessage } from '../lib/format';
import { roleLabel } from '../lib/roles';
import {
  IconUser, IconShield, IconMoon, IconUsers, IconInfo, IconLogout, IconMail, IconReport,
} from './icons';

export function AccountMenu() {
  const { profile, firstName, isAdmin, isManagerOrAdmin } = useAuth();
  const { motionReduced } = useAppearance();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const isAwf = profile?.role === 'awf';

  useEffect(() => {
    setOpen(false);
  }, [profile?.role, profile?.uid]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      const firstItem = menuRef.current?.querySelector<HTMLElement>('[role="menuitem"]');
      firstItem?.focus();
    });
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function onMenuKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const menuItems = Array.from(
      menuRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? [],
    );
    if (menuItems.length === 0) return;
    const currentIndex = menuItems.indexOf(document.activeElement as HTMLElement);
    let nextIndex: number | null = null;
    if (e.key === 'ArrowDown') {
      nextIndex = currentIndex === -1 ? 0 : (currentIndex + 1) % menuItems.length;
    } else if (e.key === 'ArrowUp') {
      nextIndex =
        currentIndex === -1
          ? menuItems.length - 1
          : (currentIndex - 1 + menuItems.length) % menuItems.length;
    } else if (e.key === 'Home') {
      nextIndex = 0;
    } else if (e.key === 'End') {
      nextIndex = menuItems.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    menuItems[nextIndex]?.focus();
  }

  async function handleSignOut() {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await signOut();
    } catch (err) {
      toast(errorMessage(err), 'error');
      setSigningOut(false);
    }
  }

  const items = [
    { to: '/settings/profile', icon: <IconUser className="h-4 w-4" />, label: 'Profile' },
    { to: '/settings/personal', icon: <IconMail className="h-4 w-4" />, label: 'Personal information' },
    { to: '/settings/security', icon: <IconShield className="h-4 w-4" />, label: 'Security' },
    { to: '/settings/appearance', icon: <IconMoon className="h-4 w-4" />, label: 'Appearance' },
    ...(isManagerOrAdmin
      ? [{ to: '/reports', icon: <IconReport className="h-4 w-4" />, label: 'Reports' }]
      : []),
    ...(isAdmin
      ? [{ to: '/settings/users', icon: <IconUsers className="h-4 w-4" />, label: 'User management' }]
      : []),
    { to: '/settings/about', icon: <IconInfo className="h-4 w-4" />, label: 'About & privacy' },
  ];

  return (
    <div className="relative" ref={ref}>
      <button
        ref={triggerRef}
        type="button"
        data-tour="account-menu"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className={`flex h-10 w-10 cursor-pointer items-center justify-center rounded-lg border text-sm font-bold text-white transition-[transform,box-shadow] hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none active:scale-95 dark:focus-visible:ring-offset-slate-950 ${
          isAwf
            ? 'border-secondary/25 bg-secondary shadow-[0_10px_24px_rgba(16,153,109,0.22)] hover:shadow-[0_14px_28px_rgba(16,153,109,0.28)] focus-visible:ring-secondary'
            : 'border-primary/20 bg-primary shadow-[0_10px_24px_rgba(36,84,216,0.22)] hover:shadow-[0_14px_28px_rgba(36,84,216,0.28)] focus-visible:ring-primary'
        }`}
      >
        {isAwf ? <IconUsers className="h-5 w-5" /> : (firstName.charAt(0) || '?').toUpperCase()}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            ref={menuRef}
            role="menu"
            aria-label="Account"
            onKeyDown={onMenuKeyDown}
            initial={motionReduced ? false : { opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ type: 'spring', stiffness: 400, damping: 30 }}
            className="surface-strong absolute right-0 z-30 mt-2 w-72 overflow-hidden p-1.5"
          >
            <div className="border-b border-slate-200/70 px-3 py-3 dark:border-slate-800/80">
              <p className="truncate text-sm font-semibold">{profile?.name || firstName}</p>
              <p className="truncate text-xs text-slate-500 dark:text-slate-400">{profile?.email}</p>
              {profile && (
                <p
                  className={`mt-1 flex items-center gap-1.5 text-xs font-semibold ${
                    isAwf
                      ? 'text-secondary dark:text-emerald-300'
                      : 'text-primary dark:text-indigo-300'
                  }`}
                >
                  {isAwf && <IconUsers className="h-3.5 w-3.5" />}
                  {roleLabel(profile.role, true)}
                </p>
              )}
            </div>
            <div role="none" className="py-1">
              {items.map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors hover:bg-white/70 focus-visible:bg-white/70 focus-visible:outline-none dark:hover:bg-slate-800/80 dark:focus-visible:bg-slate-800/80"
                >
                  <span className="text-slate-500 dark:text-slate-400">{item.icon}</span>
                  {item.label}
                </Link>
              ))}
            </div>
            <button
              type="button"
              role="menuitem"
              disabled={signingOut}
              onClick={() => void handleSignOut()}
              className="flex w-full cursor-pointer items-center gap-3 rounded-md border-t border-slate-200/70 px-3 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger-soft focus-visible:bg-danger-soft focus-visible:outline-none disabled:opacity-50 dark:border-slate-800/80 dark:text-red-300 dark:hover:bg-red-950/80"
            >
              <IconLogout className="h-4 w-4" />
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
