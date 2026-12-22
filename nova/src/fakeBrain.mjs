// 試験と、画面の確かめに使う偽の頭脳。Claude Code を呼ばない。
const defaultScript = async (text, ask) => {
  if (text.includes('消して')) {
    const r = await ask('Bash', { command: 'rm -rf 古いファイル' });
    return r.decision === 'allow' ? '消しました。' : '消すのは取りやめました。';
  }
  if (text.includes('調べて')) {
    await ask('Read', { file_path: 'メモ.md' });
    await new Promise((r) => setTimeout(r, 600));
    return '調べました。メモに要点があります。';
  }
  return `（試験用の返事）${text}`;
};

export function createFakeBrain({ script = defaultScript } = {}) {
  let ask = async () => ({ decision: 'deny', reason: '' });
  let n = 0;
  const calls = [];
  return {
    calls,
    setAsk(fn) { ask = fn; },
    run({ text, sessionId, onEvent }) {
      calls.push({ text, sessionId });
      let finished = false;
      const id = sessionId ?? `fake-${++n}`;
      const done = (e) => { if (finished) return; finished = true; onEvent({ type: 'done', sessionId: id, ...e }); };
      queueMicrotask(async () => {
        onEvent({ type: 'session', id });
        try { done({ text: await script(text, ask, (e) => { if (!finished) onEvent(e); }), isError: false }); }
        catch (e) { done({ text: `Claude Code を動かせませんでした。${e.message}`, isError: true }); }
      });
      return { stop() { done({ text: '止めました。', isError: false, stopped: true }); } };
    },
  };
}
