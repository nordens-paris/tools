// Runs before the page draws (a file, not inline, so the Content-Security-Policy can refuse inline scripts).
// Apply a saved theme before first paint.
try {
  const t = localStorage.getItem('np-theme');
  if (t) document.documentElement.dataset.theme = t;
} catch {}
// Wowhead item tooltips on hover (read by tooltips.js, which loads next).
const whTooltips = { colorLinks: false, iconizeLinks: false, renameLinks: false };
