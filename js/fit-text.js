const MIN = 16;
const MAX = 168;

// box に収まる最大の文字の大きさにする。box の大きさが変わるたびに測り直す
export function fitText(box, el) {
  const fits = (size) => {
    el.style.fontSize = `${size}px`;
    return el.scrollWidth <= box.clientWidth && el.offsetHeight <= box.clientHeight;
  };
  function largest() {
    let low = MIN;
    let high = MAX + 1;
    while (high - low > 1) {
      const middle = Math.floor((low + high) / 2);
      if (fits(middle)) low = middle;
      else high = middle;
    }
    return low;
  }
  function fit() {
    if (!box.clientWidth || !box.clientHeight) return;
    // まず言葉の途中で折らずに試し、長い言葉のせいで小さくなりすぎる時だけ途中で折る
    el.style.overflowWrap = 'normal';
    let size = largest();
    if (size < 24) {
      el.style.overflowWrap = 'anywhere';
      size = largest();
    }
    el.style.fontSize = `${size}px`;
  }
  const observer = new ResizeObserver(fit);
  observer.observe(box);
  document.fonts.addEventListener('loadingdone', fit);
  return () => {
    observer.disconnect();
    document.fonts.removeEventListener('loadingdone', fit);
  };
}
