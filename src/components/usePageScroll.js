import { useEffect } from 'react';

const SECTIONS = [
  ['intro', 'Intro'],
  ['track-record', 'Record'],
  ['top-trades', 'Trades'],
  ['how', 'Method'],
  ['gates', 'Gates'],
  ['questions', 'Questions'],
  ['close', 'Trial']
];

// Scroll progress, hero depth, and a reading playhead.
// Writes CSS variables so the page can move without rerendering.
export default function usePageScroll(ref) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return undefined;

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let frame = 0;
    let reading = null;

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

      const marker = window.innerHeight * 0.38;
      let label = SECTIONS[0][1];
      for (const [id, name] of SECTIONS) {
        const section = document.getElementById(id);
        if (section && section.getBoundingClientRect().top <= marker) label = name;
      }
      const readout = root.querySelector('[data-scroll-readout]');
      if (readout) {
        const text = `${label}  ·  ${Math.round(p * 100)}%`;
        if (readout.textContent !== text) readout.textContent = text;
      }

      if (reduce) return;

      const focus = window.innerHeight * 0.46;
      let best = null;
      let bestDist = Infinity;
      root.querySelectorAll('[data-read]').forEach((node) => {
        const rect = node.getBoundingClientRect();
        if (rect.bottom < 72 || rect.top > window.innerHeight - 48) return;
        const dist = Math.abs(rect.top + rect.height / 2 - focus);
        if (dist < bestDist) {
          bestDist = dist;
          best = node;
        }
      });
      if (best !== reading) {
        if (reading) reading.classList.remove('is-reading');
        if (best) best.classList.add('is-reading');
        reading = best;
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
      if (reading) reading.classList.remove('is-reading');
    };
  }, [ref]);
}
