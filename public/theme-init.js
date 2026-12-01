// Applies the colour theme before the first render to avoid a flash (see src/hooks/useTheme.ts).
// Kept as a same-origin file: the Content-Security-Policy forbids inline scripts.
(function () {
  var preference = null;
  try {
    preference = window.localStorage.getItem("brvm:theme");
  } catch (_error) {
    preference = null;
  }
  var dark =
    preference === "dark" ||
    (preference !== "light" && window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
})();
