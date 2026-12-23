export type MissionId = 'watch' | 'research' | 'gold' | 'sabotage' | 'unrest';

export interface MissionDef {
  name: string;
  effect: string;
  /** Dauer eines Versuchs. Beobachten endet nie und ist ungefährlich. */
  rounds: number;
  /** Erfolgschance in Prozent, bevor die Abwehr des Gegners zählt. */
  chance: number;
}

export const MISSIONS: Record<MissionId, MissionDef> = {
  research: { name: 'Technologie stehlen', effect: 'Bringt eine Technologie, die das andere Volk schon kennt', rounds: 10, chance: 50 },
  gold: { name: 'Gold stehlen', effect: 'Je größer die Stadt, desto mehr Gold', rounds: 6, chance: 70 },
  sabotage: { name: 'Sabotage', effect: 'Zerstört die Hälfte der angesammelten Produktion, höchstens 50', rounds: 10, chance: 55 },
  unrest: { name: 'Unruhe stiften', effect: 'Senkt die Zufriedenheit der Stadt 8 Runden lang um 3', rounds: 6, chance: 65 },
  watch: { name: 'Beobachten', effect: 'Zeigt die Stadt, ihr Umland und was sie baut', rounds: 0, chance: 100 },
};

export const MISSION_IDS = Object.keys(MISSIONS) as MissionId[];
