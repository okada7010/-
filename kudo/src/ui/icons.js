// 画面のアイコン（線の絵。24×24 のマスに、このツール用に描いたもの）。飾りなので、読み上げには出さない
const P = {
  gear: '<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2.1"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.2 2.2M16.2 16.2l2.2 2.2M18.4 5.6l-2.2 2.2M7.8 16.2l-2.2 2.2"/>',
  undo: '<path d="M8.5 5 4.5 9l4 4"/><path d="M5 9h9a5 5 0 0 1 0 10H9"/>',
  redo: '<path d="m15.5 5 4 4-4 4"/><path d="M19 9h-9a5 5 0 0 0 0 10h5"/>',
};

export function icon(name, cls = '') {
  const el = document.createElement('span');
  el.className = `ic${cls ? ' ' + cls : ''}`;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  return el;
}
