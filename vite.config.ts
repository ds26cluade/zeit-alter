import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';

/** Schreibt die Liste aller gebauten Dateien in den Service Worker, damit das Spiel offline startet. */
function offline(): Plugin {
  return {
    name: 'zeitalter-offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const statics = readdirSync('public');
      const files = [...new Set(['index.html', ...Object.keys(bundle), ...statics])].sort();
      const hash = createHash('sha256').update(readFileSync('index.html'));
      for (const f of files) {
        const out = bundle[f];
        hash.update(f);
        hash.update(out ? (out.type === 'chunk' ? out.code : out.source) : statics.includes(f) ? readFileSync(`public/${f}`) : '');
      }
      const source = readFileSync('src/sw.js', 'utf8')
        .replace('__FILES__', JSON.stringify(['./', ...files.filter((f) => f !== 'index.html')]))
        .replace('__VERSION__', hash.digest('hex').slice(0, 12));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  // Relative Pfade, damit dieselbe Ausgabe unter jeder Adresse läuft.
  base: './',
  plugins: [offline()],
  // Großzügige Zeitgrenze: Der Rechner bei GitHub braucht für die Tests mehr als doppelt so lange.
  test: { include: ['tests/**/*.test.ts'], testTimeout: 30_000 },
});
