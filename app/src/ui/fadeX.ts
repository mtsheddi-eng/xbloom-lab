/** Sideways rows of chips (`.fade-x`) dissolve at an edge only while there is more to scroll in that direction, the same on both sides.
 *  Sets data-fx on the row: "s" = more hidden at the start (right in Arabic), "e" = more hidden at the end (left). A chosen chip that is
 *  out of view is brought into view the first time the row appears. */
export function initFadeX() {
  const seen = new WeakSet<Element>();
  let raf = 0;
  const upd = (el: HTMLElement) => {
    const max = el.scrollWidth - el.clientWidth, sl = Math.abs(el.scrollLeft);
    const v = max <= 2 ? '' : `${sl > 2 ? 's' : ''}${sl < max - 2 ? ' e' : ''}`.trim();
    if (el.dataset.fx !== v) el.dataset.fx = v;
  };
  const reveal = (el: HTMLElement) => {
    const on = el.querySelector<HTMLElement>('[aria-checked="true"], [aria-pressed="true"]'); if (!on) return;
    const er = el.getBoundingClientRect(), cr = on.getBoundingClientRect(), pad = 24;
    const d = cr.left < er.left + pad ? cr.left - (er.left + pad) : cr.right > er.right - pad ? cr.right - (er.right - pad) : 0;
    if (d) el.scrollLeft += d;
  };
  const scan = () => {
    document.querySelectorAll<HTMLElement>('.fade-x').forEach(el => {
      if (!seen.has(el)) { seen.add(el); reveal(el); }
      upd(el);
    });
  };
  const soon = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(scan); };
  document.addEventListener('scroll', e => { const t = e.target; if (t instanceof HTMLElement && t.classList.contains('fade-x')) upd(t); }, true);
  window.addEventListener('resize', soon);
  new MutationObserver(soon).observe(document.body, { childList: true, subtree: true });
  document.fonts?.ready.then(soon);
  soon();
}
