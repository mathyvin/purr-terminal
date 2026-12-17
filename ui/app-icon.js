'use strict';
/* The picture of the app: the chosen figure on a rounded tile, always in color. Used for the window (taskbar, Alt+Tab) while the app runs, and by
   tools/make-icon.mjs for assets/purr.ico (always Sumi), which the shortcut shows. Every pixel of the figure covers whole pixels of the picture. */
const APP_TILE = { light: '#d9dbe0', dark: '#15171c' };
function appIconCanvas(size, id = settings.avatar) {
  const n = size % 24 === 0 || Math.floor(size / 24) * 24 >= size * .75 ? 24 : 16, k = Math.max(1, Math.floor(size / n)), figure = document.createElement('canvas');
  AVATARS.draw(figure, AVATARS.list.some(a => a.id === id) ? id : 'sumi', 'idle', 1000, n, true);
  const px = figure.getContext('2d').getImageData(0, 0, n, n).data; let sum = 0, count = 0; for (let i = 0; i < px.length; i += 4) if (px[i + 3]) { sum += .2126 * px[i] + .7152 * px[i + 1] + .0722 * px[i + 2]; count++; }
  const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d'); g.imageSmoothingEnabled = false;
  g.fillStyle = count && sum / count < 110 ? APP_TILE.light : APP_TILE.dark; g.beginPath(); g.roundRect(0, 0, size, size, Math.round(size * .2)); g.fill(); /* a dark figure on a light tile, a light one on a dark tile */
  const at = Math.floor((size - n * k) / 2); g.drawImage(figure, at, at, n * k, n * k); return c;
}
let appIconShown = '';
/* Tells the main process when another figure was chosen */
function syncAppIcon() { if (appIconShown === settings.avatar) return; appIconShown = settings.avatar; try { bridge.appIcon(appIconCanvas(48).toDataURL('image/png')); } catch {} }
