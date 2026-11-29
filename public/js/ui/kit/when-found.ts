// What an action asks to show (a lane, a card, a param's ∿) renders once its pane opens, which may wait on the
// pattern engine starting: look for it each frame, up to `ms`. A press or key elsewhere first gives up, so a late
// find never takes over what the person did next.
export function whenFound<E extends Element = HTMLElement>(selector: string, then: (el: E) => void, ms = 10_000) {
  const until = performance.now() + ms, ac = new AbortController(), on = { capture: true, signal: ac.signal };
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => ac.abort(), on);
  const find = () => {
    const el = ac.signal.aborted ? null : document.querySelector<E>(selector);
    if (el || ac.signal.aborted || performance.now() >= until) ac.abort();
    else requestAnimationFrame(find);
    if (el) then(el);
  };
  requestAnimationFrame(find);
}
