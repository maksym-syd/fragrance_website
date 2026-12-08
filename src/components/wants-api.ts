// TEMPORARY: until the data branch lands, RoomApi has no wants yet. Deleted at the merge, when
// callers read api.wants / api.addWant / api.removeWant directly.
import type { RoomApi, WriteResult } from '../hooks/useRoom';
import type { Want, WantTarget } from '../lib/wants';

export interface WantsApi {
  wants: Want[];
  addWant: (target: WantTarget) => Promise<WriteResult>;
  removeWant: (id: string) => Promise<WriteResult>;
}

const NONE: Want[] = [];
const notYet = async (): Promise<WriteResult> => ({ ok: false, message: 'Want to smell isn’t available yet' });

export function wantsOf(api: RoomApi): WantsApi {
  const a = api as RoomApi & Partial<WantsApi>;
  return { wants: a.wants ?? NONE, addWant: a.addWant ?? notYet, removeWant: a.removeWant ?? notYet };
}
