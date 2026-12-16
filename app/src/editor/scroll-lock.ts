// Locked scrolling of two notes: both move by the same number of pixels, keeping the offset they had when locked.
export function lockScroll(left: Window, right: Window): () => void {
  const offset = right.scrollY - left.scrollY;
  /** Positions set by the lock itself, whose scroll events must not be sent back. */
  const expected = new Map<Window, number>();
  const follow = (from: Window, to: Window, delta: number) => () => {
    if (expected.get(from) === from.scrollY) {
      expected.delete(from);
      return;
    }
    expected.delete(from);
    const before = to.scrollY;
    to.scrollTo(to.scrollX, from.scrollY + delta);
    if (to.scrollY !== before) expected.set(to, to.scrollY);
  };
  const onLeft = follow(left, right, offset);
  const onRight = follow(right, left, -offset);
  left.addEventListener('scroll', onLeft, { passive: true });
  right.addEventListener('scroll', onRight, { passive: true });
  return () => {
    left.removeEventListener('scroll', onLeft);
    right.removeEventListener('scroll', onRight);
  };
}
