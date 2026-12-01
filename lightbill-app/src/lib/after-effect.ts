/**
 * Runs `fn` right after the current effect instead of inside it, so state
 * updates made by a data loader land in their own render rather than
 * cascading from the effect body. Returns a cleanup that cancels the call
 * when the effect is torn down first (e.g. React Strict Mode's double mount),
 * which also avoids a duplicate request.
 */
export function afterEffect(fn: () => unknown): () => void {
  let active = true;
  queueMicrotask(() => {
    if (active) fn();
  });
  return () => {
    active = false;
  };
}
