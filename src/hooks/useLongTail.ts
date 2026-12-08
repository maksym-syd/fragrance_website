import { useEffect, useState } from 'react';
import { loadLongTail, peekLongTail, type LongTail } from '../lib/longtail';
import { LONGTAIL_FILE } from '../lib/longtail-manifest';
import type { ProfilesStatus } from './useProfiles';

/**
 * The long tail (~2 MB gzipped): Fragrantica perfumes the table leaves out. Fetched once `wanted`
 * is true, like useProfiles; call both with the same flag and the two files load in parallel.
 */
export function useLongTail(wanted: boolean): { longTail: LongTail | null; status: ProfilesStatus; retry: () => void } {
  const [longTail, setLongTail] = useState<LongTail | null>(peekLongTail);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const go = wanted && !longTail && !!LONGTAIL_FILE;

  useEffect(() => {
    if (!go) return;
    let live = true;
    setFailed(false);
    loadLongTail().then(
      (lt) => live && setLongTail(lt),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [go, attempt]);

  const status: ProfilesStatus = longTail ? 'ready' : !LONGTAIL_FILE ? 'missing' : failed ? 'failed' : go ? 'loading' : 'idle';
  return { longTail, status, retry: () => setAttempt((n) => n + 1) };
}
