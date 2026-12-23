/** The one switch for phone budgets. A touch screen whose short side is under 600 CSS px. ?phone=1 or ?phone=0 sets it for a test. Systems read this value; they do not sniff the browser themselves.
 *  No imports, and no page needed: tools/layers_check.mjs loads the systems in Node. */
const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('phone');
export const phone: boolean = asked === '1' ? true : asked === '0' || typeof matchMedia === 'undefined' ? false
  : matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;
