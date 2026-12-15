// 同じ操作のくり返しを止める（2.17 から。OpenJarvis の loop guard を参考にした）。
// 1 つの頼みの中で、まったく同じ道具・同じ中身の操作が max 回を超えたら止める。
// 様子を見る道具（作業の出力を読むなど）は、くり返すのがふつうなので数えない。
const POLLING = new Set(['BashOutput', 'TaskOutput', 'TodoWrite', 'TaskList', 'TaskGet']);

const stable = (v) => {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
};

export function createLoopGuard({ max = 5 } = {}) {
  const counts = new Map();
  return {
    // 'ok' か、止めるなら { blocked: true, count }
    note(tool, input) {
      if (POLLING.has(tool)) return 'ok';
      const key = `${tool}:${stable(input)}`;
      const n = (counts.get(key) ?? 0) + 1;
      counts.set(key, n);
      return n > max ? { blocked: true, count: n } : 'ok';
    },
  };
}
