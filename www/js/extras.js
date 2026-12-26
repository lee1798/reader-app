// The fun parts: snow and a New Year greeting in the holidays, and a cat to pet.
import { $, el, on, screen, back, settings, icon } from './util.js';

const holidays = (now = new Date()) => (now.getMonth() === 11 && now.getDate() >= 23) || (now.getMonth() === 0 && now.getDate() <= 7);
const season = () => new Date().getFullYear() + (new Date().getMonth() === 11 ? 1 : 0);

export function snow() {
  const wanted = holidays() && settings.snow !== 'off';
  const layer = $('.snow');
  if (!wanted) return layer?.remove();
  if (layer) return;
  const flakes = Array.from({ length: 18 }, (_, i) => `<i style="left:${(i * 37) % 100}%;animation-delay:-${(i * 7) % 11}s;animation-duration:${8 + i % 5}s;font-size:${10 + i % 4 * 4}px">❄</i>`);
  document.body.append(el(`<div class="snow" aria-hidden="true">${flakes.join('')}</div>`));
}

export function greeting() {
  if (!holidays() || localStorage.getItem('liboo-greeted') === String(season())) return '';
  return `<div class="card greet"><h2>Happy New Year ${season()}!</h2><p class="ta">புத்தாண்டு வாழ்த்துக்கள்</p><button class="link" data-act="greeted">Thank you</button></div>`;
}
export const greeted = () => localStorage.setItem('liboo-greeted', season());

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
