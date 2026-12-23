/** A continuation may only act for the selection that scheduled it. */
export function latest() {
  let number = 0;
  return {
    begin() { const mine = ++number; return () => mine === number; },
    cancel() { number++; },
  };
}
