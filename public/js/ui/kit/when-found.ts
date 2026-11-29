// What an action asks to show (a lane, a card, a param's ∿) renders a frame or a few later, once its pane opens: wait
// for it, up to `frames` frames.
export function whenFound<E extends Element = HTMLElement>(selector: string, then: (el: E) => void, frames = 20) {
  const find = () => {
    const el = document.querySelector<E>(selector);
    if (el) then(el);
    else if (--frames > 0) requestAnimationFrame(find);
  };
  requestAnimationFrame(find);
}
