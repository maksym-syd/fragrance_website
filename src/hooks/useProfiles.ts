import { useEffect, useState } from 'react';
import type { Profiles } from '../lib/fragrantica-format';
import { loadProfiles, peekProfiles } from '../lib/profiles';
import { PROFILE_FILES } from '../lib/profiles-manifest';

/** idle: not wanted yet · missing: no table built for this site. */
export type ProfilesStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'missing';

/**
 * The Fragrantica table (~4 MB gzipped), shared by every screen. It is fetched once `wanted` is
 * true: Search and For you want it on open; Add only when a ?fid or a table search needs it.
 * Already loaded elsewhere means ready at once, without a flash. A failure can be retried.
 */
export function useProfiles(wanted = true): { profiles: Profiles | null; status: ProfilesStatus; error: string; retry: () => void } {
  const [profiles, setProfiles] = useState<Profiles | null>(peekProfiles);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const go = wanted && !profiles && !!PROFILE_FILES;

  useEffect(() => {
    if (!go) return;
    let live = true;
    setError('');
    loadProfiles().then(
      (p) => live && setProfiles(p),
      (e: unknown) => live && setError(e instanceof Error ? e.message || 'Request failed' : String(e)),
    );
    return () => {
      live = false;
    };
  }, [go, attempt]);

  const status: ProfilesStatus = profiles ? 'ready' : !PROFILE_FILES ? 'missing' : error ? 'failed' : go ? 'loading' : 'idle';
  return { profiles, status, error, retry: () => setAttempt((n) => n + 1) };
}
