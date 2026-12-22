import { startApp } from './ui/app';
import { ask, dialog } from './ui/dom';
import './ui/style.css';

void startApp();

if (import.meta.env.PROD && 'serviceWorker' in navigator) void watchForUpdates(navigator.serviceWorker);

/** Lädt neue Fassungen im Hintergrund und bietet dann einen Neustart an. */
async function watchForUpdates(sw: ServiceWorkerContainer): Promise<void> {
  // Beim allerersten Besuch gibt es noch nichts zu ersetzen.
  let installed = sw.controller !== null;
  sw.addEventListener('controllerchange', () => {
    if (installed && !dialog('confirm').open) {
      ask('Neue Version geladen', 'Deine Partie ist gespeichert. Nach dem Neustart geht es mit der neuen Version weiter.', 'Jetzt neu starten', () => location.reload());
    }
    installed = true;
  });
  const registration = await sw.register('./sw.js');
  // Auf dem iPhone bleibt die App oft tagelang im Hintergrund, daher auch beim Zurückkehren nachsehen.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => undefined);
  });
}
