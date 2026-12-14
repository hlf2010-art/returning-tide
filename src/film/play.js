import { createFilm } from './render.js';
import { getLang } from '../ui/i18n.js';

const status = document.querySelector('[role=status]');
const button = document.querySelector('button'), seek = document.querySelector('input');
const sound = document.querySelector('#sound'), audio = document.querySelector('audio');
const nav = document.querySelector('nav');
const text = (cn, en) => getLang() === 'zh' ? cn : en;
document.querySelector('a').textContent = text('返回游戏', 'Back to game');

async function play() {
  const film = await createFilm(document.querySelector('canvas'));
  const resize = () => {
    const cssWidth = Math.min(innerWidth, innerHeight * 16 / 9);
    film.resize(Math.min(1920, Math.max(320, Math.round(cssWidth * devicePixelRatio))));
    film.draw(time);
  };
  let time = 0, start = 0, handle, timer, playing = false;
  let audible = false;
  const sync = () => {
    sound.textContent = audible ? text('静音', 'Mute') : text('开启声音', 'Sound on');
    sound.setAttribute('aria-pressed', String(audible));
    if (audible && playing) {
      audio.currentTime = time;
      audio.play().catch(error => {
        if (error.name === 'AbortError') return;
        audible = false;
        sync();
      });
    } else audio.pause();
  };
  sound.onclick = () => { audible = !audible; sync(); };
  const wake = () => {
    nav.classList.remove('quiet');
    clearTimeout(timer);
    if (playing) timer = setTimeout(() => nav.classList.add('quiet'), 1800);
  };
  function draw() {
    time = Math.min(film.duration, (performance.now() - start) / 1000);
    film.draw(time);
    seek.value = time;
    if (time < film.duration) handle = requestAnimationFrame(draw);
    else toggle(false);
  }
  function toggle(active) {
    cancelAnimationFrame(handle);
    playing = active;
    if (playing) {
      if (time >= film.duration) time = 0;
      start = performance.now() - time * 1000;
      handle = requestAnimationFrame(draw);
    }
    button.textContent = playing ? text('暂停', 'Pause') :
      time >= film.duration ? text('重播', 'Replay') : text('播放', 'Play');
    sync();
    wake();
  }
  resize();
  addEventListener('resize', resize);
  addEventListener('pointermove', wake);
  addEventListener('pointerdown', wake);
  document.addEventListener('visibilitychange', () => { if (document.hidden) toggle(false); });
  document.querySelector('canvas').onclick = button.onclick = () => toggle(!playing);
  seek.max = film.duration;
  seek.oninput = () => {
    time = Number(seek.value);
    start = performance.now() - time * 1000;
    film.draw(time);
    if (audible) audio.currentTime = time;
    if (!playing) toggle(false);
  };
  button.disabled = seek.disabled = sound.disabled = false;
  status.remove();
  toggle(!matchMedia('(prefers-reduced-motion: reduce)').matches);
}
play().catch(error => {
  console.error(error);
  status.textContent = text('镜头载入失败，请刷新重试', 'Could not load film. Reload to retry.');
});
