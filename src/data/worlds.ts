export type WorldId = 'continent' | 'islands';

export const WORLDS: Record<WorldId, { name: string; effect: string }> = {
  continent: { name: 'Festland', effect: 'Alle Völker beginnen auf derselben Landmasse' },
  islands: { name: 'Inseln', effect: 'Jedes Volk beginnt auf einer eigenen Insel, weitere sind frei' },
};
