import { useEffect, useState } from 'react';
import type { Profiles } from '../lib/fragrantica-format';
import { loadProfiles, peekProfiles } from '../lib/profiles';
import { PROFILE_FILES } from '../lib/profiles-manifest';

export type ProfilesStatus = 'loading' | 'ready' | 'failed' | 'missing';

/**
 * The Fragrantica table: starts loading on mount unless `lazy`, renders at once when it is
 * already loaded. `retry` starts a new attempt after a failure.
 */
export function useProfiles(lazy = false): { profiles: Profiles | null; status: ProfilesStatus; error: string; retry: () => void; load: () => void } {
  const [profiles, setProfiles] = useState<Profiles | null>(peekProfiles);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(lazy ? 0 : 1);

  useEffect(() => {
    if (profiles || attempt === 0 || !PROFILE_FILES) return;
    let live = true;
    setError('');
    loadProfiles().then(
      (p) => live && setProfiles(p),
      (e: unknown) => live && setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      live = false;
    };
  }, [profiles, attempt]);

  const status: ProfilesStatus = profiles ? 'ready' : !PROFILE_FILES ? 'missing' : error ? 'failed' : 'loading';
  return { profiles, status, error, retry: () => setAttempt((a) => a + 1), load: () => setAttempt((a) => a || 1) };
}
