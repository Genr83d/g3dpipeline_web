import type { AppUser } from '../types';
import type { Actor } from '../services/jobService';

/** What to call an account: its name, or its email until it has one. */
export function userDisplayName(user: Pick<AppUser, 'name' | 'email'>): string {
  return user.name.trim() || user.email;
}

/** What to call the signed-in person on what they write. */
export function actorDisplayName(actor: Actor): string {
  return actor.displayName?.trim() || actor.firstName || actor.email || 'User';
}

/** Richness tier for choosing the best label when the same person (same UID)
 *  appears under different historical names — e.g. legacy mobile completions
 *  that wrote first-name-only ("Alex") alongside web or collaborator records
 *  that hold the full profile name ("Alex Griffiths").
 *
 *  0 = empty, 1 = email fallback, 2 = single word, 3 = multi-word full name. */
export function personNameRank(name: string): number {
  const trimmed = name.trim();
  if (!trimmed) return 0;
  if (trimmed.includes('@')) return 1;
  return /\s/.test(trimmed) ? 3 : 2;
}

/** Pick the clearer display name for the same person across records.
 *  A fuller name ("Alex Griffiths") always wins over a shorter first-name
 *  ("Alex") or email fallback, regardless of which record is newer. Within the
 *  same richness tier, a prefix expansion ("Alex G" -> "Alex Griffiths") wins;
 *  otherwise `preferCandidateOnTie` lets callers keep the newer name on a real
 *  rename (false when iterating newest-first, true when oldest-first). */
export function preferPersonName(
  current: string,
  candidate: string,
  options?: { preferCandidateOnTie?: boolean },
): string {
  const cur = current.trim();
  const cand = candidate.trim();
  if (!cand) return cur;
  if (!cur) return cand;

  const curRank = personNameRank(cur);
  const candRank = personNameRank(cand);
  if (candRank !== curRank) return candRank > curRank ? cand : cur;

  const curLower = cur.toLowerCase();
  const candLower = cand.toLowerCase();
  if (candLower.startsWith(curLower) && cand.length > cur.length) return cand;
  if (curLower.startsWith(candLower) && cur.length > cand.length) return cur;

  return options?.preferCandidateOnTie ? cand : cur;
}
