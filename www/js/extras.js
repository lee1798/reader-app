// The fun parts: snow and a New Year greeting in the holidays, and a cat to pet.
import { $, el, on, screen, back, settings, icon } from './util.js';

const holidays = (now = new Date()) => (now.getMonth() === 11 && now.getDate() >= 23) || (now.getMonth() === 0 && now.getDate() <= 7);

export function snow() {
  const wanted = holidays() && settings.snow !== 'off';
  const layer = $('.snow');
  if (!wanted) return layer?.remove();
  if (layer) return;
  const flakes = Array.from({ length: 18 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:-${(i * 7) % 11}s;animation-duration:${8 + i % 5}s;font-size:${10 + i % 4 * 4}px">❄</i>`);
  document.body.append(el(`<div class="snow" aria-hidden="true">${flakes.join('')}</div>`));
}

// Wishes that appear by themselves on their days. Dates are [month, day]; festivals that follow the moon are not listed.
const WISHES = [
  { id: 'christmas', from: [12, 23], to: [12, 26], title: () => 'Merry Christmas!', ta: 'இனிய கிறிஸ்துமஸ் வாழ்த்துக்கள்' },
  { id: 'newyear', from: [12, 27], to: [1, 7], title: year => `Happy New Year ${year}!`, ta: 'புத்தாண்டு வாழ்த்துக்கள்' },
  { id: 'pongal', from: [1, 14], to: [1, 15], title: () => 'Happy Thai Pongal!', ta: 'இனிய தைப்பொங்கல் வாழ்த்துக்கள்' },
  { id: 'avurudu', from: [4, 13], to: [4, 14], title: () => 'Happy Sinhala and Tamil New Year!', ta: 'இனிய புத்தாண்டு வாழ்த்துக்கள் · සුභ අලුත් අවුරුද්දක් වේවා' },
];
function wishToday(now = new Date()) {
  const day = (now.getMonth() + 1) * 100 + now.getDate();
  for (const wish of WISHES) {
    const from = wish.from[0] * 100 + wish.from[1], to = wish.to[0] * 100 + wish.to[1];
    if (from <= to ? day >= from && day <= to : day >= from || day <= to) {
      const year = now.getFullYear() + (from > to && now.getMonth() === 11 ? 1 : 0);
      return { ...wish, year, key: wish.id === 'newyear' ? String(year) : `${wish.id}-${year}` };
    }
  }
  return null;
}
export function greeting() {
  const wish = settings.wishes !== 'off' && wishToday();
  if (!wish || localStorage.getItem('liboo-greeted') === wish.key) return '';
  return `<div class="card greet"><h2>${wish.title(wish.year)}</h2><p class="ta">${wish.ta}</p><button class="link" data-act="greeted">Thank you</button></div>`;
}
export const greeted = () => localStorage.setItem('liboo-greeted', wishToday()?.key || '');
export const showAgain = () => localStorage.removeItem('liboo-greeted');

export function cat() {
  let count = Number(localStorage.getItem('liboo-cat')) || 0;
  const node = screen(`<div class="head"><button class="ib" data-act="close" aria-label="Back">${icon('back')}</button><h1>Reading break</h1></div>
    <div class="body center cat"><button data-act="pet" aria-label="Pet the cat">
    <svg width="260" height="240" viewBox="0 0 260 240" aria-hidden="true"><path class="body-shape" d="M60 100 62 35l45 35h46l45-35 2 65q22 26 14 62-14 56-84 56T46 162q-8-36 14-62z"/>
    <path class="eyes open" d="M99 112v18M161 112v18"/><path class="eyes shut" d="M85 122q14 14 28 0M147 122q14 14 28 0"/><path class="eyes" d="M118 156q12 12 24 0"/></svg></button>
    <h2 aria-live="polite">Tap or stroke the cat</h2><p class="sm"></p></div>`);
  const pet = $('[data-act=pet]', node);
  let timer, last = 0;
  const show = () => { $('.sm', node).textContent = `Petted ${count} times.`; };
  function purr() {
    if (Date.now() - last < 350) return;
    last = Date.now();
    localStorage.setItem('liboo-cat', ++count);
    pet.classList.add('happy');
    $('h2', node).textContent = 'Purr… ♡';
    navigator.vibrate?.(30);
    clearTimeout(timer);
    timer = setTimeout(() => pet.classList.remove('happy'), 1200);
    show();
  }
  on(node, { close: back, pet: purr });
  pet.addEventListener('pointermove', purr);
  show();
}
