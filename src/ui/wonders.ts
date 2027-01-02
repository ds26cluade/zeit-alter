import { BUILDINGS, WONDER_IDS } from '../data/buildings';
import type { WonderId } from '../data/buildings';
import { LENGTHS } from '../data/lengths';
import { TECHS } from '../data/techs';
import { turnsToBuild } from '../engine/city';
import { WONDER_POINTS, wonderCity, wondersOf } from '../engine/state';
import type { City, GameState } from '../engine/state';
import { show } from './choosers';
import type { Option } from './choosers';
import { rounds } from './format';
import { peopleOf } from './peoples';

/** Alle Weltwunder der Partie: eigene, noch freie und die der anderen. */
export function showWonders(state: GameState, me: number, open: (city: City) => void): void {
  const { techs, explored } = state.players[me]!;
  const nothing = () => {};
  const free: Option[] = [];
  const own: Option[] = [];
  const foreign: Option[] = [];
  const later: Option[] = [];
  for (const id of WONDER_IDS) {
    const { name, effect, tech } = BUILDINGS[id];
    if (TECHS[tech!].era >= LENGTHS[state.length].eras) continue;
    const site = wonderCity(state, id);
    const mine = state.cities.find((c) => c.owner === me && c.build === id);
    if (site?.owner === me) own.push({ name, right: site.name, detail: effect, pick: () => open(site) });
    else if (site) foreign.push({ name, right: explored[site.pos] ? site.name : 'unbekannt', detail: `${effect}. Gehört den ${peopleOf(state, site.owner).replace(/([^n])$/, '$1n')}`, info: !explored[site.pos], pick: () => open(site) });
    else if (mine) own.push({ name, right: `noch ${rounds(turnsToBuild(state, mine, id)!)}`, detail: `Im Bau in ${mine.name}. ${effect}`, pick: () => open(mine) });
    else if (techs.includes(tech!)) free.push({ name, right: `${BUILDINGS[id].cost} Produktion`, detail: effect, info: true, pick: nothing });
    else later.push({ name, right: `ab ${TECHS[tech!].name}`, detail: effect, info: true, pick: nothing });
  }
  show('Weltwunder', `Jedes gibt es auf der Welt nur einmal, und jedes zählt ${WONDER_POINTS} Punkte. Davon in deinem Reich: ${wondersOf(state, me).length || 'keine'}. Gebaut werden sie in einer Stadt wie ein Gebäude, kaufen kann man sie nicht.`, [
    { heading: 'Deine', options: own },
    { heading: 'Noch frei', options: free },
    { heading: 'Bei anderen Völkern', options: foreign },
    { heading: 'Später', options: later },
  ]);
}

/** Sätze für das Fenster am Rundenbeginn. */
export const wonderText = {
  mine: (id: WonderId, city: string): string => `${city} vollendet das Weltwunder „${BUILDINGS[id].name}“: ${BUILDINGS[id].effect}.`,
  lost: (id: WonderId, city: string, people: string): string => `Die ${people} waren schneller: Das Weltwunder „${BUILDINGS[id].name}“ steht jetzt bei ihnen. Die Produktion in ${city} bleibt für den nächsten Auftrag erhalten.`,
};
