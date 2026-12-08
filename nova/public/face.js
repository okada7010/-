// NOVA の顔：計器の輪と、まん中のアメーバ。状態で色と動きが変わる。
const LOOK = {
  idle: { color: '#35d0c0', speed: 0.25, wave: 0.03, spin: 0.05 },
  listening: { color: '#4fd08a', speed: 1.6, wave: 0.10, spin: 0.1 },
  thinking: { color: '#f2c14e', speed: 0.8, wave: 0.04, spin: 0.9 },
  working: { color: '#ff9f43', speed: 1.0, wave: 0.05, spin: 1.5 },
  speaking: { color: '#5ab8ff', speed: 2.2, wave: 0.12, spin: 0.1 },
  confirming: { color: '#ff5d5d', speed: 0.6, wave: 0.03, spin: 0.0 },
};

// '#35d0c0' と透明度から 'rgba(...)' を作る
function rgba(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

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
    // アメーバ：ゆっくり形を変える体（ゆらぐ輪郭・伸びる足・核・つぶつぶ）
    const amp = 0.05 + look.wave * 0.9;
    const sp = 0.4 + look.speed * 0.5;
    // 体の半径。低い波を重ねて、ぐにゃっとした形にする。ときどき 1 本、足（突起）が伸びる
    const foot = t * 0.23 * sp;
    const footLen = 0.10 + 0.08 * Math.sin(t * 0.7 * sp);
    const radius = (a, scale, ph) => {
      let k = 1
        + amp * 0.9 * Math.sin(a * 2 + t * 0.9 * sp + ph)
        + amp * 0.6 * Math.sin(a * 3 - t * 1.3 * sp + 1.7 + ph)
        + amp * 0.35 * Math.sin(a * 5 + t * 2.1 * sp + 0.4 + ph);
      const d = Math.atan2(Math.sin(a - foot), Math.cos(a - foot));
      k += footLen * Math.exp(-(d * d) / 0.12);
      return R * scale * k;
    };
    const blobPath = (scale, ph, ox = 0, oy = 0) => {
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const a = (i / 120) * Math.PI * 2;
        const r = radius(a, scale, ph);
        const x = cx + ox + Math.cos(a) * r; const y = cy + oy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      }
      ctx.closePath();
    };
    // 体の中身（真ん中が濃く、ふちが薄い）
    const g = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 0.9);
    g.addColorStop(0, rgba(look.color, 0.42)); g.addColorStop(0.7, rgba(look.color, 0.16)); g.addColorStop(1, rgba(look.color, 0.05));
    ctx.globalAlpha = blink; ctx.fillStyle = g; blobPath(0.72, 0); ctx.fill();
    // 膜（外のふちと、内側のうすい膜）
    ctx.strokeStyle = look.color; ctx.lineWidth = 3; ctx.globalAlpha = 0.9 * blink; blobPath(0.72, 0); ctx.stroke();
    ctx.lineWidth = 1.5; ctx.globalAlpha = 0.3 * blink; blobPath(0.62, 0.8); ctx.stroke();
    // つぶつぶ（体の中をただよう）
    ctx.fillStyle = look.color;
    for (let i = 0; i < 14; i++) {
      const a = i * 2.4 + t * 0.15 * sp * (i % 2 ? 1 : -1);
      const rr = R * (0.18 + 0.36 * ((i * 0.618) % 1)) * (1 + 0.08 * Math.sin(t * sp + i));
      ctx.globalAlpha = (0.25 + 0.35 * ((i * 0.37) % 1)) * blink;
      ctx.beginPath(); ctx.arc(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr, R * (0.012 + 0.014 * ((i * 0.53) % 1)), 0, Math.PI * 2); ctx.fill();
    }
    // 核（少しずれて、ゆっくり動く。話すときはふくらむ）
    const pulse = 0.5 + 0.5 * Math.sin(t * look.speed * 2);
    const nx = R * 0.08 * Math.sin(t * 0.5 * sp); const ny = R * 0.06 * Math.cos(t * 0.37 * sp);
    ctx.globalAlpha = (0.35 + 0.15 * pulse) * blink; blobPath(0.2 + 0.03 * pulse, 2.1, nx, ny); ctx.fill();
    ctx.globalAlpha = 0.85 * blink; ctx.beginPath(); ctx.arc(cx + nx, cy + ny, R * 0.07, 0, Math.PI * 2); ctx.fill();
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
