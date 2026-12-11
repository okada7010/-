// NOVA の顔：まるいスライム。動きと表情は style.css の [data-state] で変わる。
export function createFace(el) {
  return {
    setState(s) { if (el.dataset.state !== s) el.dataset.state = s; },
  };
}
