// NOVA の顔：輪と波の形。状態で色と動きが変わる。
const LOOK = {
  idle: { color: '#35d0c0', speed: 0.25, wave: 0.03, spin: 0.05 },
  listening: { color: '#4fd08a', speed: 1.6, wave: 0.10, spin: 0.1 },
  thinking: { color: '#f2c14e', speed: 0.8, wave: 0.04, spin: 0.9 },
  working: { color: '#ff9f43', speed: 1.0, wave: 0.05, spin: 1.5 },
  speaking: { color: '#5ab8ff', speed: 2.2, wave: 0.12, spin: 0.1 },
  confirming: { color: '#ff5d5d', speed: 0.6, wave: 0.03, spin: 0.0 },
};

export function createFace(canvas) {
  const ctx = canvas.getContext('2d');
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  let state = 'idle';
  let t = 0;
  let last = 0;
  let raf = 0;

  function draw() {
    const look = LOOK[state] ?? LOOK.idle;
    const w = canvas.width; const h = canvas.height; const cx = w / 2; const cy = h / 2; const R = Math.min(w, h) * 0.3;
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = look.color; ctx.fillStyle = look.color; ctx.lineCap = 'round';
    const blink = state === 'confirming' ? 0.55 + 0.45 * Math.sin(t * 5) : 1;

    // 外の輪（切れ目のある輪が回る）
    ctx.globalAlpha = 0.35 * blink; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const a = t * look.spin * (i % 2 ? -1 : 1) + i * 2.1;
      ctx.beginPath(); ctx.arc(cx, cy, R * (1.18 + i * 0.07), a, a + 1.4 + i * 0.5); ctx.stroke();
    }
    // 目盛り
    ctx.globalAlpha = 0.25;
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2; const r1 = R * 1.05; const r2 = R * (i % 5 ? 1.08 : 1.11);
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2); ctx.stroke();
    }
    // 十字の目当て
    ctx.globalAlpha = 0.18; ctx.lineWidth = 1;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      ctx.beginPath(); ctx.moveTo(cx + dx * R * 1.36, cy + dy * R * 1.36); ctx.lineTo(cx + dx * R * 1.5, cy + dy * R * 1.5); ctx.stroke();
    }
    // 外周の棒（声の大きさの計器のように伸び縮みする）
    ctx.lineWidth = 3;
    for (let i = 0; i < 72; i++) {
      const a = (i / 72) * Math.PI * 2 - Math.PI / 2;
      const n = 0.5 + 0.5 * Math.sin(i * 1.7 + t * look.speed * 4) * Math.sin(i * 0.37 - t * look.speed * 2.3);
      const len = R * (0.02 + look.wave * 1.6 * n);
      ctx.globalAlpha = (0.25 + 0.6 * n) * blink;
      ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * R * 0.93, cy + Math.sin(a) * R * 0.93); ctx.lineTo(cx + Math.cos(a) * (R * 0.93 + len), cy + Math.sin(a) * (R * 0.93 + len)); ctx.stroke();
    }
    // 考えている・作業しているときは、探る光が回る
    if (state === 'thinking' || state === 'working') {
      const a = t * look.spin * 1.6;
      const g = ctx.createConicGradient(a, cx, cy);
      g.addColorStop(0, 'transparent'); g.addColorStop(0.82, 'transparent'); g.addColorStop(1, look.color);
      ctx.globalAlpha = 0.22; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, R * 0.9, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = look.color;
    }
    // 波の輪
    ctx.globalAlpha = 0.9 * blink; ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i <= 180; i++) {
      const a = (i / 180) * Math.PI * 2;
      const k = Math.sin(a * 6 + t * look.speed * 3) * 0.6 + Math.sin(a * 11 - t * look.speed * 2) * 0.4;
      const r = R * (0.72 + look.wave * k);
      const x = cx + Math.cos(a) * r; const y = cy + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    }
    ctx.closePath(); ctx.stroke();
    // 芯
    const pulse = 0.5 + 0.5 * Math.sin(t * look.speed * 2);
    ctx.globalAlpha = 0.12 + 0.1 * pulse; ctx.beginPath(); ctx.arc(cx, cy, R * (0.42 + 0.05 * pulse), 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 0.8 * blink; ctx.beginPath(); ctx.arc(cx, cy, R * 0.09, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
  }

  function frame(now) {
    t += Math.min(0.05, (now - last) / 1000); last = now;
    draw();
    raf = requestAnimationFrame(frame);
  }
  function restart() {
    cancelAnimationFrame(raf);
    if (still.matches) { draw(); return; }
    last = performance.now();
    raf = requestAnimationFrame(frame);
  }
  still.addEventListener('change', restart);
  restart();

  return {
    setState(s) { state = s; if (still.matches) draw(); },
  };
}
