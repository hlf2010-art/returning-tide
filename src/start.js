// Keep the painted title independent of WebGL, the world and the game fonts.
import './polyfills.js';
import './ui/fonts.js';
import './ui/title.css';
import { applyStatic, getLang, setLang, t } from './ui/i18n.js';
import { createTitleScreen } from './ui/titleScreen.js';

const entry = document.getElementById('entry');
applyStatic(entry);
const title = createTitleScreen();
performance.mark('tide-title');

// The regular settings handler arrives with the game.
const languages = entry.querySelector('.lang-quick');
function chooseLanguage(event) {
  const button = event.target.closest('button');
  if (button) setLang(button.dataset.v);
  syncLanguage();
}
function syncLanguage() {
  for (const b of languages.querySelectorAll('button')) b.classList.toggle('on', b.dataset.v === getLang());
}
syncLanguage();
languages.addEventListener('click', chooseLanguage);

import('./main.js').then(({ start }) => {
  languages.removeEventListener('click', chooseLanguage);
  return start(title);
}).catch((error) => {
  console.error(error);
  title.fail();
  const button = document.createElement('button');
  button.className = 'mbtn primary';
  button.dataset.t = 'retryStartup';
  button.textContent = t('retryStartup');
  button.addEventListener('click', () => location.reload());
  entry.querySelector('.actions').replaceChildren(button);
});
