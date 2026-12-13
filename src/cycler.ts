// Turns each <select> in the menus into a "◀ value ▶" control that works with a gamepad, keyboard, mouse and touch.
// The <select> stays (hidden) as the source of truth, so existing change handlers keep working.
const cyclers: { sel: HTMLSelectElement; btn: HTMLButtonElement; val: HTMLElement }[] = [];

export function cycleSelect(sel: HTMLSelectElement, dir: number) {
  const n = sel.options.length;
  if (!n) return;
  sel.selectedIndex = (sel.selectedIndex + dir + n) % n;
  sel.dispatchEvent(new Event('change'));
  refreshCyclers();
}

export function setupCyclers(root: ParentNode = document) {
  root.querySelectorAll<HTMLSelectElement>('select').forEach((sel) => {
    if (sel.dataset.cycler) return;
    sel.dataset.cycler = '1';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'cycler';
    btn.innerHTML = '<span class="cy-arrow">◀</span><span class="cy-val"></span><span class="cy-arrow">▶</span>';
    // click the left third to go back, anywhere else to go forward
    btn.addEventListener('click', (e) => {
      const r = btn.getBoundingClientRect();
      const back = e instanceof MouseEvent && e.detail > 0 && e.clientX < r.left + r.width / 3;
      cycleSelect(sel, back ? -1 : 1);
    });
    sel.style.display = 'none';
    sel.after(btn);
    cyclers.push({ sel, btn, val: btn.querySelector('.cy-val')! });
  });
  refreshCyclers();
}

/** show each select's current choice (call after code sets a value directly) */
export function refreshCyclers() {
  for (const c of cyclers) {
    const o = c.sel.options[c.sel.selectedIndex];
    c.val.textContent = o ? o.textContent : '';
    c.btn.style.display = c.sel.closest('label')?.style.display === 'none' ? 'none' : '';
  }
}
