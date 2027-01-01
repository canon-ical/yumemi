// yumemi yumemi/front -- Holds the active stylesheet rule collector (class name -> CSS text,
// insertion order). `sketch_css.collect` swaps it in while rendering a page.
let rules = null;

export function add(name, css) {
  if (rules !== null && !rules.has(name)) rules.set(name, css);
}

export function start() {
  const previous = rules;
  rules = new Map();
  return previous;
}

export function finish(previous) {
  const css = rules === null ? "" : [...rules.values()].join("\n\n");
  rules = previous;
  return css;
}
