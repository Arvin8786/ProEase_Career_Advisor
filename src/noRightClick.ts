// Turns off the mouse right-click menu. It stays on in text boxes (so people can paste), for touch and for the keyboard.
document.addEventListener('contextmenu', (e: MouseEvent) => {
  if (e.button !== 2 || (e as PointerEvent).pointerType === 'touch') return;
  if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]:not([contenteditable="false"])')) return;
  e.preventDefault();
});
export {};
