// 수화 전에 사용자가 고른 칸의 순서를 적는다. 같은 값을 정하는 칸이 둘 이상이면(약속일의 날짜 칩과 달력) DOM에 남은 값만으로는
// 사용자가 마지막에 고른 쪽을 알 수 없다. 레이아웃 맨 앞에서 칸을 순서대로 남기고(같은 칸은 맨 뒤로 옮긴다),
// 수화하는 쪽이 lastChangedBeforeHydration(initial-input.ts)으로 읽는다. 많아야 64칸만 둔다.
// 라디오·체크박스는 누름(click)으로 적는다. 이미 골라진 라디오를 다시 누르면 input·change가 나지 않지만 click은 난다
// (라벨 누름, 스페이스·화살표 선택도 click을 낸다). 다른 칸은 값이 바뀔 때(input·change)만 적는다. 달력을 열었다 닫기만 한 것은 고른 것이 아니다.
export const recordEarlyInputOrder = `(() => {
  const order = [];
  window.bbyEarlyInputOrder = order;
  const checkable = (input) => input.type === 'radio' || input.type === 'checkbox';
  const note = (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement)) return;
    if ((event.type === 'click') !== checkable(target)) return;
    const index = order.indexOf(target);
    if (index !== -1) order.splice(index, 1);
    else if (order.length === 64) order.shift();
    order.push(target);
  };
  window.addEventListener('input', note, true);
  window.addEventListener('change', note, true);
  window.addEventListener('click', note, true);
})();`;

export function EarlyInputOrder() {
  return <script id="early-input-order">{recordEarlyInputOrder}</script>;
}
