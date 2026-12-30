// 画面のアイコン（線の絵。24×24 のマスに、このツール用に描いたもの）。飾りなので、読み上げには出さない
const P = {
  home: '<path d="M3.5 11.5 12 4.5l8.5 7"/><path d="M5.5 10.2v9.3h13v-9.3"/><path d="M10 19.5v-5h4v5"/>',
  all: '<rect x="4" y="4.5" width="6.7" height="6.7" rx="1.4"/><rect x="13.3" y="4.5" width="6.7" height="6.7" rx="1.4"/><rect x="4" y="13.3" width="6.7" height="6.7" rx="1.4"/><rect x="13.3" y="13.3" width="6.7" height="6.7" rx="1.4"/>',
  info: '<path d="M12 20.5s-6.3-5.4-6.3-10.2a6.3 6.3 0 0 1 12.6 0c0 4.8-6.3 10.2-6.3 10.2z"/><circle cx="12" cy="10.3" r="2.3"/>',
  sched: '<path d="M4 6.5h8.5"/><path d="M8.5 12h11.5"/><path d="M5.5 17.5h8"/>',
  daily: '<rect x="5.5" y="5" width="13" height="15.5" rx="1.8"/><path d="M9.5 3.5h5v3h-5z"/><path d="M8.8 11.5h6.4"/><path d="M8.8 15.5h4.2"/>',
  todo: '<path d="m4.3 6.8 1.7 1.7 3-3.3"/><path d="m4.3 13.3 1.7 1.7 3-3.3"/><path d="M12.5 7h7.2"/><path d="M12.5 13.5h7.2"/><path d="M5 19.5h14.7"/>',
  zumen: '<rect x="3.8" y="5" width="16.4" height="14" rx="1.5"/><path d="M3.8 9.5h16.4"/><path d="M9.3 9.5V19"/><path d="m12.5 16 2.2-3.3 2.3 3.3z"/>',
  shiryo: '<path d="M3.5 7.2a1.7 1.7 0 0 1 1.7-1.7h4l2 2.2h7.6a1.7 1.7 0 0 1 1.7 1.7v8a1.7 1.7 0 0 1-1.7 1.7H5.2a1.7 1.7 0 0 1-1.7-1.7z"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.6a2.4 2.4 0 1 1 3.5 2.1c-.8.5-1.2 1-1.2 1.9"/><path d="M12 16.8h.01"/>',
  set: '<path d="M4 7.5h8.5"/><path d="M17.5 7.5H20"/><circle cx="15" cy="7.5" r="2.4"/><path d="M4 16.5h2.5"/><path d="M11.5 16.5H20"/><circle cx="9" cy="16.5" r="2.4"/>',
  camera: '<path d="M4 9a1.7 1.7 0 0 1 1.7-1.7h1.9l1.3-2h6.2l1.3 2h1.9A1.7 1.7 0 0 1 20 9v8.3a1.7 1.7 0 0 1-1.7 1.7H5.7A1.7 1.7 0 0 1 4 17.3z"/><circle cx="12" cy="13" r="3.2"/>',
  album: '<path d="M4 9a1.7 1.7 0 0 1 1.7-1.7h1.9l1.3-2h6.2l1.3 2h1.9A1.7 1.7 0 0 1 20 9v8.3a1.7 1.7 0 0 1-1.7 1.7H5.7A1.7 1.7 0 0 1 4 17.3z"/><circle cx="12" cy="13" r="3.2"/>',
  mail: '<rect x="3.5" y="6" width="17" height="12" rx="1.7"/><path d="m4.2 7.3 7.8 6 7.8-6"/>',
  pen: '<path d="m4.3 19.7 1-4.2L16.5 4.3a1.6 1.6 0 0 1 2.3 0l.9.9a1.6 1.6 0 0 1 0 2.3L8.5 18.7z"/><path d="m14.6 6.2 3.2 3.2"/>',
  alert: '<path d="M12 4.5 20.5 19h-17z"/><path d="M12 10.2v4.3"/><path d="M12 16.8h.01"/>',
  check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.3 2.6 2.6 5-5.4"/>',
  note: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.2"/><path d="M12 7.9h.01"/>',
  go: '<path d="m9.5 6 6 6-6 6"/>',
  undo: '<path d="M8.5 5 4.5 9l4 4"/><path d="M5 9h9a5 5 0 0 1 0 10H9"/>',
  redo: '<path d="m15.5 5 4 4-4 4"/><path d="M19 9h-9a5 5 0 0 0 0 10h5"/>',
  menu: '<path d="M4 7h16"/><path d="M4 12h16"/><path d="M4 17h16"/>',
  flag: '<path d="M6 20.5V4"/><path d="M6 5h11.5l-2.2 3.5 2.2 3.5H6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.3V12l3.2 2"/>',
  sun: '<circle cx="12" cy="12" r="3.8"/><path d="M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M6 18l1.4-1.4M16.6 7.4 18 6"/>',
  moon: '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7z"/>',
  bell: '<path d="M6.5 16.5v-5.3a5.5 5.5 0 0 1 11 0v5.3l1.5 1.7H5z"/><path d="M10.2 20.2h3.6"/><path d="M12 5.7V4"/>',
  // ごみ箱：ふた（lid）は、ボタンに触れると開く（style.css）
  trash: '<g class="lid"><path d="M4.8 7.3h14.4"/><path d="M9.3 7.3V5h5.4v2.3"/></g><path d="m6.7 7.3.8 11.4a1.5 1.5 0 0 0 1.5 1.4h6a1.5 1.5 0 0 0 1.5-1.4l.8-11.4"/><path d="M10.2 11v5.3"/><path d="M13.8 11v5.3"/>',
  phone: '<path d="M6.2 4h3l1.3 4-2 1.5a11 11 0 0 0 5.9 5.9l1.5-2 4 1.3v3A1.8 1.8 0 0 1 18 19.5 14.3 14.3 0 0 1 4.4 6 1.8 1.8 0 0 1 6.2 4z"/>'
};

export function icon(name, cls = '') {
  const el = document.createElement('span');
  el.className = `ic${cls ? ' ' + cls : ''}`;
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] || ''}</svg>`;
  return el;
}
