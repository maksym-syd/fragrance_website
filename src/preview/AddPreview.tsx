// Dev-only: the Add tab against fixtures with a fake room, so it can be checked without signing
// in. See preview/vite.config.ts. Not imported by the app.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import AddFragrance from '../components/AddFragrance';
import type { RoomApi } from '../hooks/useRoom';
import type { Fragrance, NewFragrance } from '../lib/types';
import '../styles.css';
import '../catalog.css';

const bottle = (id: string, name: string, house: string): Fragrance => ({
  id, room_id: 'r', name, house, concentration: null, notes: [], perfumers: [], accords: [],
  notes_top: [], notes_heart: [], notes_base: [], release_year: null, added_by: null, created_at: '',
});

function Preview() {
  const [fragrances, setFragrances] = useState<Fragrance[]>([bottle('1', 'Black Temple', 'Maison Exemple')]);
  const [opened, setOpened] = useState<string | null>(null);
  const api = {
    fragrances,
    addFragrance: async (f: NewFragrance) => {
      const created = { ...bottle(String(fragrances.length + 1), f.name, f.house), ...f };
      setFragrances((list) => [...list, created]);
      return { ok: true, data: created };
    },
  } as unknown as RoomApi;
  return (
    <div className="app">
      <main className="page">
        <div className="room">
          {opened && <p className="notice" role="status">Would open bottle {opened}</p>}
          <AddFragrance api={api} onOpen={setOpened} />
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <MemoryRouter initialEntries={[`/r/DEMO/add${location.search}`]}>
    <Routes>
      <Route path="/r/:code/add" element={<Preview />} />
    </Routes>
  </MemoryRouter>,
);
