// 画面のアイコン（線の絵。24×24 のマスに、このツール用に描いたもの）。飾りなので、読み上げには出さない
const P = {
  c: '<rect x="3.5" y="7" width="10" height="10" rx="1.6"/><path d="M13.5 10h7v4h-7"/><path d="M5 20h7"/><path d="M6.5 17v3"/><path d="M10.5 17v3"/>',
  b: '<circle cx="7" cy="14" r="3.8"/><circle cx="17.5" cy="9.5" r="2.5"/><path d="m5.7 10.4 10.8-3.3"/><path d="m8.3 17.6 10.6-6"/>',
  a: '<circle cx="12" cy="10.5" r="6.5"/><circle cx="12" cy="10.5" r="1.8"/><path d="M3.5 19.5h17"/>',
  home: '<path d="M3.5 11.5 12 4.5l8.5 7"/><path d="M5.5 10.2v9.3h13v-9.3"/><path d="M10 19.5v-5h4v5"/>',
  daily: '<rect x="5.5" y="5" width="13" height="15.5" rx="1.8"/><path d="M9.5 3.5h5v3h-5z"/><path d="M8.8 11.5h6.4"/><path d="M8.8 15.5h4.2"/>',
  zumen: '<rect x="3.8" y="5" width="16.4" height="14" rx="1.5"/><path d="M3.8 9.5h16.4"/><path d="M9.3 9.5V19"/><path d="m12.5 16 2.2-3.3 2.3 3.3z"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.6a2.4 2.4 0 1 1 3.5 2.1c-.8.5-1.2 1-1.2 1.9"/><path d="M12 16.8h.01"/>',
  pen: '<path d="m4.3 19.7 1-4.2L16.5 4.3a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.5 18.7z"/><path d="m14.6 6.2 3.2 3.2"/>',
  alert: '<path d="M12 4.5 20.5 19h-17z"/><path d="M12 10.2v4.3"/><path d="M12 16.8h.01"/>',
  check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
  note: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.2"/><path d="M12 7.9h.01"/>',
  go: '<path d="m9.5 6 6 6-6 6"/>',
  undo: '<path d="M8.5 5 4.5 9l4 4"/><path d="M5 9h9a5 5 0 0 1 0 10H9"/>',
  redo: '<path d="m15.5 5 4 4-4 4"/><path d="M19 9h-9a5 5 0 0 0 0 10h5"/>',
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>'
};

export function icon(name, cls = '') {
  const el = document.createElement('span');
  el.className = `ic${cls ? ' ' + cls : ''}`;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  return el;
}
