import { bootstrapApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { App } from './app/app';

if (typeof document !== 'undefined') {
  // Evita que la rueda del mouse cambie el valor de los inputs numéricos
  document.addEventListener(
    'wheel',
    (e) => {
      const el = e.target;
      if (
        el instanceof HTMLInputElement &&
        el.type === 'number' &&
        el === document.activeElement
      ) {
        el.blur(); // pierde el foco y la página sigue haciendo scroll
      }
    },
    { capture: true, passive: true },
  );
}

bootstrapApplication(App, appConfig).catch((err) => console.error(err));