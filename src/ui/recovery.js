import { getLang } from './i18n.js';

// The scene contains baked render targets. Restoring the WebGL context alone
// cannot restore their pixels, so rebuild via a user-initiated reload.
export function guardFrames(canvas, frame, recover) {
  let stopped = false;
  function fail(reason) {
    if (stopped) return;
    stopped = true;
    recover(reason);
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    fail('context');
  });
  return (now) => {
    if (stopped) return;
    try { frame(now); }
    catch (error) { console.error('Game frame failed', error); fail('frame'); }
  };
}

export function showRecovery({ reason, playing, save, exportProgress, reload }) {
  const T = (zh, en) => getLang() === 'zh' ? zh : en;
  const checkpoint = () => !playing || (reason === 'context' && save());
  const saved = checkpoint();
  const panel = document.createElement('dialog');
  panel.id = 'recovery';
  panel.setAttribute('aria-labelledby', 'recovery-title');
  panel.innerHTML = '<section><h2 id="recovery-title"></h2><p role="status"></p><div></div></section>';
  panel.querySelector('h2').textContent = reason === 'context'
    ? T('图形连接已中断', 'Graphics context lost')
    : T('游戏运行中断', 'Game interrupted');
  const status = panel.querySelector('p');
  status.textContent = !playing ? T('请重新加载场景。', 'Reload to rebuild the scene.')
    : saved ? T('进度已保存，请重新加载场景。', 'Progress saved. Reload to rebuild the scene.')
    : reason === 'frame' ? T('已保留上次存档。可在重新加载前导出当前进度。', 'Your last save is unchanged. You can export your current progress before reloading.')
    : T('未能保存进度，请先导出再重新加载。', 'Could not save. Export your progress before reloading.');
  function button(label, action, primary = false) {
    const b = document.createElement('button');
    b.className = primary ? 'mbtn primary' : 'mbtn';
    b.textContent = label;
    b.addEventListener('click', action);
    panel.querySelector('div').appendChild(b);
  }
  if (!saved) button(T('导出进度', 'Export progress'), () => {
    if (!exportProgress()) status.textContent = T('导出失败，已保留原存档。', 'Export failed. Your previous save is unchanged.');
  }, true);
  button(T('重新加载', 'Reload'), () => {
    if (saved || checkpoint() || confirm(T('未保存的进度将丢失，仍要重新加载吗？', 'Unsaved changes will be lost. Reload anyway?'))) reload();
  }, saved);
  panel.addEventListener('cancel', (e) => e.preventDefault());
  panel.addEventListener('keydown', (e) => e.stopPropagation());
  panel.addEventListener('click', (e) => e.stopPropagation());
  document.body.appendChild(panel);
  if (panel.showModal) panel.showModal();
  else { panel.setAttribute('open', ''); panel.querySelector('button').focus(); }
}
