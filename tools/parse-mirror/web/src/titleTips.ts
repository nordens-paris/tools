// Table cells and chart bars explain themselves in a `title`, which a browser shows to a mouse only. Here a tap shows it
// too, and so does the keyboard: each table or panel is one tab stop, and the arrow keys go from cell to cell inside it.
// (Pills and headings have the tips of components/Hint.tsx.)

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}
export type Arrow = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';

/**
 * The box an arrow key goes to from `from`: the nearest one that way in the same row or, up and down, the one closest
 * to straight above or below in the nearest row that has any. Undefined at the edge.
 */
export function nextBox(from: Box, boxes: Box[], key: Arrow): number | undefined {
  const mid = (b: Box) => [(b.left + b.right) / 2, (b.top + b.bottom) / 2] as const;
  const [x, y] = mid(from);
  const across = key === 'ArrowLeft' || key === 'ArrowRight';
  const sign = key === 'ArrowRight' || key === 'ArrowDown' ? 1 : -1;
  const ahead = boxes
    .map((b, i) => ({ i, dx: mid(b)[0] - x, dy: mid(b)[1] - y, sameRow: mid(b)[1] > from.top && mid(b)[1] < from.bottom }))
    .filter((b) => (across ? b.sameRow && b.dx * sign > 0.5 : !b.sameRow && b.dy * sign > 0.5));
  if (across) return ahead.sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx))[0]?.i;
  const row = Math.min(...ahead.map((b) => Math.abs(b.dy)));
  return ahead.filter((b) => Math.abs(b.dy) < row + 8).sort((a, b) => Math.abs(a.dx) - Math.abs(b.dx))[0]?.i;
}

/** What does something of its own on a tap, and has its own tab stop. */
const CONTROLS = 'a, button, input, select, textarea, label, summary, [role="button"], [role="tab"]';
const GROUPS = 'table, section, .panel';

export function startTitleTips(root: HTMLElement): void {
  const bubble = document.createElement('div');
  bubble.className = 'title-tip';
  bubble.hidden = true;
  // The title itself is already read out as the element's description.
  bubble.setAttribute('aria-hidden', 'true');
  document.body.append(bubble);
  let shownFor: Element | undefined;

  const hide = () => {
    bubble.hidden = true;
    shownFor = undefined;
  };
  const show = (el: Element) => {
    const text = el.getAttribute('title');
    if (!text) return hide();
    shownFor = el;
    bubble.textContent = text;
    bubble.hidden = false;
    const at = el.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = bubble;
    const { clientWidth, clientHeight } = document.documentElement;
    bubble.style.left = `${Math.max(8, Math.min(clientWidth - w - 8, (at.left + at.right) / 2 - w / 2))}px`;
    bubble.style.top = `${at.bottom + 6 + h > clientHeight && at.top - 6 - h > 0 ? at.top - 6 - h : at.bottom + 6}px`;
  };

  let touch = false;
  document.addEventListener('pointerdown', (e) => (touch = e.pointerType !== 'mouse'), true);
  document.addEventListener('click', (e) => {
    const el = e.target instanceof Element ? e.target.closest('[title]') : null;
    if (!touch || !el || el === shownFor || (e.target as Element).closest(CONTROLS)) hide();
    else show(el);
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target as Element;
    if (el.matches('[title]') && el.matches(':focus-visible')) show(el);
    else if (!touch) hide();
  });
  document.addEventListener('focusout', () => !touch && hide());
  window.addEventListener('scroll', hide, true);
  window.addEventListener('resize', hide);

  const own = (group: Element) =>
    [...group.querySelectorAll<HTMLElement>('[title]')].filter((el) => el.title && !el.closest(CONTROLS) && el.closest(GROUPS) === group && el.getClientRects().length > 0);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return hide();
    if (!/^Arrow/.test(e.key) || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    const el = document.activeElement;
    if (!(el instanceof HTMLElement) || el.dataset.titleStop === undefined) return;
    const group = el.closest(GROUPS);
    if (!group) return;
    const cells = own(group).filter((x) => x !== el);
    const next = nextBox(el.getBoundingClientRect(), cells.map((c) => c.getBoundingClientRect()), e.key as Arrow);
    // At the edge the key scrolls the page, as it does anywhere else.
    if (next === undefined) return;
    e.preventDefault();
    unstop(el);
    stop(cells[next]);
    cells[next].focus();
    // Focusing may scroll it into view, and scrolling hides the bubble a moment later.
    requestAnimationFrame(() => requestAnimationFrame(() => document.activeElement === cells[next] && show(cells[next])));
  });

  const stop = (el: HTMLElement) => {
    el.tabIndex = 0;
    el.dataset.titleStop = '';
  };
  const unstop = (el: HTMLElement) => {
    el.removeAttribute('tabindex');
    delete el.dataset.titleStop;
  };
  // One tab stop per table or panel, put back when the page has drawn it anew.
  const addStops = () => {
    const groups = new Set<Element>();
    for (const el of root.querySelectorAll('[title]')) {
      const group = el.closest(GROUPS);
      if (group) groups.add(group);
    }
    for (const group of groups) {
      const cells = own(group);
      const has = cells.filter((c) => c.dataset.titleStop !== undefined);
      if (!has.length) {
        const first = cells.find((c) => !c.hasAttribute('tabindex'));
        if (first) stop(first);
      }
    }
    if (shownFor && !shownFor.isConnected) hide();
  };
  let timer: number | undefined;
  new MutationObserver(() => {
    timer ??= window.setTimeout(() => {
      timer = undefined;
      addStops();
    }, 400);
  }).observe(root, { childList: true, subtree: true });
}
