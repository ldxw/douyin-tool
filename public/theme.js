/* Applied before first paint so a saved dark theme never flashes light. */
(function () {
  try {
    var saved = localStorage.getItem('dy-theme');
    var dark = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? '#090b10' : '#f5f6f8';
  } catch (e) { /* private mode: keep the light default */ }
})();
