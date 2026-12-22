// ポートがもう使われているとき、それが NOVA かを確かめる。
// 同じ版の NOVA なら、その画面を開けばよい。違う版（古い NOVA）なら閉じてもらい、こちらが代わりに動く。
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function whoIsOnPort(port, { fetchFn = fetch, timeoutMs = 2000 } = {}) {
  const base = `http://127.0.0.1:${port}`;
  try {
    const r = await fetchFn(`${base}/nova-info`, { signal: AbortSignal.timeout(timeoutMs) });
    if (r.ok) {
      const j = await r.json().catch(() => null);
      if (j?.nova === true) return { kind: 'nova', version: String(j.version ?? '') };
    }
    // 2.12.2 までの NOVA は /nova-info を持たない。画面に NOVA の印があるかで見分ける
    const h = await fetchFn(`${base}/`, { signal: AbortSignal.timeout(timeoutMs) });
    const text = h.ok ? await h.text() : '';
    if (/name="nova-token"/.test(text)) return { kind: 'old-nova', version: '' };
    return { kind: 'other' };
  } catch {
    return { kind: 'other' };
  }
}

// 動いている NOVA に閉じてもらい、ポートが空くまで待つ（空いたら true）
export async function askToQuit(port, { fetchFn = fetch, waitMs = 10000, isFree }) {
  try {
    const r = await fetchFn(`http://127.0.0.1:${port}/quit`, { method: 'POST', headers: { 'x-nova-quit': '1' }, signal: AbortSignal.timeout(2000) });
    if (!r.ok) return false;
  } catch { return false; }
  const end = Date.now() + waitMs;
  while (Date.now() < end) {
    if (await isFree()) return true;
    await sleep(200);
  }
  return false;
}
