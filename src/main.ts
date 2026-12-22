import { startApp } from './ui/app';
import './ui/style.css';

void startApp();

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js');
}
