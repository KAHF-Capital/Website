import { useEffect } from 'react';

// Lights the card under the cursor on any page. --lx/--ly feed the .spot wash.
export function useSpotPointer() {
  useEffect(() => {
    const fine = window.matchMedia('(pointer: fine)').matches;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || reduce) return undefined;

    const onMove = (event) => {
      const spot = event.target.closest?.('[data-spot]');
      if (!spot) return;
      const rect = spot.getBoundingClientRect();
      spot.style.setProperty('--lx', `${event.clientX - rect.left}px`);
      spot.style.setProperty('--ly', `${event.clientY - rect.top}px`);
    };

    document.addEventListener('pointermove', onMove, { passive: true });
    return () => document.removeEventListener('pointermove', onMove);
  }, []);
}

// Writes pointer position onto the stage as unitless --nx/--ny and onto the
// hero as --hx/--hy, so the page can react in CSS without rerendering.
export default function useStagePointer(ref) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;

    const fine = window.matchMedia('(pointer: fine)').matches;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || reduce) return undefined;

    let frame = 0;
    let cx = window.innerWidth * 0.68;
    let cy = window.innerHeight * 0.38;
    let seen = false;

    const apply = () => {
      frame = 0;
      root.style.setProperty('--nx', ((cx / window.innerWidth) - 0.5).toFixed(4));
      root.style.setProperty('--ny', ((cy / window.innerHeight) - 0.5).toFixed(4));
      const hero = root.querySelector('[data-hero]');
      if (!hero) return;
      const rect = hero.getBoundingClientRect();
      hero.style.setProperty('--hx', `${cx - rect.left}px`);
      hero.style.setProperty('--hy', `${cy - rect.top}px`);
    };

    const onMove = (event) => {
      seen = true;
      cx = event.clientX;
      cy = event.clientY;
      if (!frame) frame = requestAnimationFrame(apply);
    };

    const onScroll = () => {
      if (seen && !frame) frame = requestAnimationFrame(apply);
    };

    root.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    apply();

    return () => {
      root.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [ref]);
}
