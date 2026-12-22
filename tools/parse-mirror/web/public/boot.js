// Runs before the page draws (a file, not inline, so the Content-Security-Policy can refuse inline scripts).
// Dark is the default on every visit. Light, once picked, lasts while the tab is open: apply it before first paint.
try {
  const t = sessionStorage.getItem('np-theme');
  if (t === 'light') document.documentElement.dataset.theme = t;
} catch {}
// Wowhead item tooltips on hover (read by tooltips.js, which loads next).
const whTooltips = { colorLinks: false, iconizeLinks: false, renameLinks: false };
