// 수화 전에 입력을 받은 칸의 순서를 적는다. 같은 값을 정하는 칸이 둘 이상이면(약속일의 날짜 칩과 달력) DOM에 남은 값만으로는
// 사용자가 마지막에 고른 쪽을 알 수 없다. 레이아웃 맨 앞에서 input·change를 받아 칸을 순서대로 남기고(같은 칸은 맨 뒤로 옮긴다),
// 수화하는 쪽이 lastChangedBeforeHydration(initial-input.ts)으로 읽는다. 많아야 64칸만 둔다.
export const recordEarlyInputOrder = `(() => {
  const order = [];
  window.bbyEarlyInputOrder = order;
  const note = (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    const index = order.indexOf(target);
    if (index !== -1) order.splice(index, 1);
    else if (order.length === 64) order.shift();
    order.push(target);
  };
  window.addEventListener('input', note, true);
  window.addEventListener('change', note, true);
})();`;

export function EarlyInputOrder() {
  return <script id="early-input-order">{recordEarlyInputOrder}</script>;
}
