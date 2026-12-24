import { CIVS } from '../data/civs';
import type { GameState } from '../engine/state';
import { parseSave } from '../engine/validate';
import { MANUAL_SLOTS, exportSave, listSaves, saveSlot } from '../storage/saves';
import { $, ask, button, dialog, el } from './dom';
import { yearName } from './format';

const MAX_FILE = 5_000_000;

export function setupSaves(game: () => GameState, load: (state: GameState) => void, toast: (text: string) => void): () => void {
  const replace = (state: GameState) =>
    ask('Spielstand laden?', `Runde ${state.turn} wird geöffnet. Deine laufende Partie geht verloren, wenn du sie nicht vorher sicherst.`, 'Laden', () => {
      dialog('saves').close();
      load(state);
    });

  async function store(slot: (typeof MANUAL_SLOTS)[number]): Promise<void> {
    try {
      await saveSlot(slot, game());
      toast(`Gespeichert auf Platz ${slot}.`);
    } catch {
      toast('Speichern ist fehlgeschlagen.');
    }
    await render();
  }

  async function render(): Promise<void> {
    const saves = await listSaves().catch(() => []);
    $('saves-list').replaceChildren(
      ...MANUAL_SLOTS.map((slot) => {
        const save = saves.find((s) => s.slot === slot);
        const box = el('div', '', 'slot');
        const when = save && new Date(save.savedAt).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' });
        box.append(el('p', save ? `Platz ${slot}: ${CIVS[save.state.players[0]!.civ].name}, ${yearName(save.state.turn)}, Runde ${save.state.turn}, ${when}` : `Platz ${slot}: leer`));
        const row = el('div', '', 'pair');
        row.append(
          button('Hier speichern', () => {
            if (!save) void store(slot);
            else ask('Platz überschreiben?', `Platz ${slot} enthält Runde ${save.state.turn}.`, 'Überschreiben', () => void store(slot));
          }),
          button('Laden', () => save && replace(save.state), { disabled: !save }),
        );
        box.append(row);
        return box;
      }),
    );
  }

  $('save-export').addEventListener('click', () => {
    exportSave(game()).catch(() => toast('Die Datei ließ sich nicht sichern.'));
  });
  const input = $<HTMLInputElement>('save-file');
  $('save-import').addEventListener('click', () => input.click());
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const state = file.size <= MAX_FILE ? parseSave(await file.text()) : null;
    if (state) replace(state);
    else toast('Diese Datei ist kein passender Spielstand.');
  });

  return () => {
    void render().then(() => dialog('saves').showModal());
  };
}
