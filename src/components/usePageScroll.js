import { useEffect } from 'react';

// Scroll progress and hero depth as CSS variables, so the page can move
// without rerendering.
export default function usePageScroll(ref) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;

    let frame = 0;

    const apply = () => {
      frame = 0;
      const height = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const p = Math.min(1, Math.max(0, window.scrollY / height));
      root.style.setProperty('--p', p.toFixed(4));

      const hero = root.querySelector('[data-hero]');
      if (hero) {
        const rect = hero.getBoundingClientRect();
        const heroP = Math.min(1, Math.max(0, -rect.top / Math.max(rect.height * 0.82, 1)));
        root.style.setProperty('--hero', heroP.toFixed(4));
      }
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };

    apply();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [ref]);
}
