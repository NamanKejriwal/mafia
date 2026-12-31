let lockCount = 0;
let savedHtmlOverflow = '';
let savedBodyOverflow = '';

/**
 * Reference-counted scroll lock for modals and bottom sheets.
 * Safe to nest and safe to call the returned unlock function multiple times.
 */
export function lockBodyScroll(): () => void {
  if (typeof document === 'undefined') {
    return () => {};
  }

  const htmlStyle = document.documentElement.style;
  const bodyStyle = document.body.style;

  if (lockCount === 0) {
    savedHtmlOverflow = htmlStyle.overflow;
    savedBodyOverflow = bodyStyle.overflow;
    htmlStyle.overflow = 'hidden';
    bodyStyle.overflow = 'hidden';
  }
  lockCount += 1;

  let unlocked = false;
  return () => {
    if (unlocked) return;
    unlocked = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0) {
      htmlStyle.overflow = savedHtmlOverflow;
      bodyStyle.overflow = savedBodyOverflow;
    }
  };
}
