/* Touch or mouse: decided by how the page is used, not by what the browser says the screen is. A Windows PC with a
   touch-capable monitor, a pen, or a remote session can report a touch screen while it is used with a mouse; the
   controls then grew for fingers nobody used. Here the class "touch" on <html> (the larger controls in app.css) is set
   when a finger touches the page, and taken off when a mouse moves or clicks. The last way is kept in this browser.
   The first time, a device that has only touch (a phone, a tablet) starts with it.

   Loaded as a plain script in <head>, before the page is drawn, so nothing changes size after it shows. */
{
  const root = document.documentElement;
  const KEY = 'ni-touch';
  let kept = null;
  try { kept = localStorage.getItem(KEY); } catch { /* storage blocked: decided anew each time */ }
  const touchOnly = matchMedia('(pointer:coarse) and (any-hover:none)').matches && !matchMedia('(any-pointer:fine)').matches;
  root.classList.toggle('touch', kept ? kept === '1' : touchOnly);
  const set = on => {
    if (root.classList.contains('touch') === on) return;
    root.classList.toggle('touch', on);
    try { localStorage.setItem(KEY, on ? '1' : '0'); } catch { /* not kept */ }
  };
  /* A finger: the controls grow once the tap is done, so what it tapped does not move from under it. */
  addEventListener('pointerup', e => { if (e.pointerType === 'touch') setTimeout(() => set(true), 400); }, { capture: true, passive: true });
  /* A mouse moving or clicking: back to the compact size. A pen counts as a mouse (it points as precisely). */
  const mouse = e => { if (e.pointerType === 'mouse' || e.pointerType === 'pen') set(false); };
  addEventListener('pointermove', mouse, { capture: true, passive: true });
  addEventListener('pointerdown', mouse, { capture: true, passive: true });
}
