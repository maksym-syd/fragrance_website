import { useEffect, useState } from 'react';
import type { Profiles } from '../lib/fragrantica-format';
import { loadProfiles, peekProfiles } from '../lib/profiles';

export type ProfilesStatus = 'idle' | 'loading' | 'ready' | 'failed';

/**
 * The Fragrantica table (~4 MB), fetched only once `wanted` turns true: when someone asks for it
 * or a route needs it. Already loaded elsewhere means ready at once. A failure can be retried.
 */
export function useProfiles(wanted: boolean): { profiles: Profiles | null; status: ProfilesStatus; retry: () => void } {
  const [state, setState] = useState<{ profiles: Profiles | null; status: ProfilesStatus }>(() => {
    const ready = peekProfiles();
    return ready ? { profiles: ready, status: 'ready' } : { profiles: null, status: 'idle' };
  });
  const [attempt, setAttempt] = useState(0);
  const go = wanted && !state.profiles;

  useEffect(() => {
    if (!go) return;
    let live = true;
    setState({ profiles: null, status: 'loading' });
    loadProfiles().then(
      (profiles) => live && setState({ profiles, status: 'ready' }),
      () => live && setState({ profiles: null, status: 'failed' }),
    );
    return () => {
      live = false;
    };
  }, [go, attempt]);

  return { ...state, retry: () => setAttempt((n) => n + 1) };
}
