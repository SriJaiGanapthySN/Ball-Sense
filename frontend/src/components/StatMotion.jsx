import { useLayoutEffect, useRef } from "react";
import { int } from "../lib/dreamFormat.js";

// Only the visible digits roll. The accessible value and the game's score are always final.
export function StatNumber({ value, duration = 750, delay = 0 }) {
  const digits = useRef(null);
  useLayoutEffect(() => {
    const node = digits.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const start = performance.now() + delay;
    let frame;
    let previous;
    function tick(now) {
      const done = reduced.matches || document.hidden || node.closest("[hidden]");
      const progress = done ? 1 : Math.min(1, Math.max(0, (now - start) / duration));
      const number = Math.round(value * (1 - (1 - progress) ** 3));
      if (number !== previous) node.textContent = int(number);
      previous = number;
      if (progress < 1 && number !== value) frame = requestAnimationFrame(tick);
    }
    tick(performance.now());
    return () => cancelAnimationFrame(frame);
  }, [value, duration, delay]);
  return <b className="sg-number" role="img" aria-label={int(value)}><i ref={digits} aria-hidden="true" /></b>;
}

export function StatBar({ value, maximum, target }) {
  return (
    <span className="sg-meter" aria-hidden="true">
      <i style={{ width: `${100 * value / maximum}%` }} />
      {target != null && <b style={{ left: `${100 * target / maximum}%` }} />}
    </span>
  );
}

export function ScoreBurst() {
  return (
    <span className="sg-burst" aria-hidden="true">
      {Array.from({ length: 18 }, (_, i) => <i key={i} style={{ "--angle": `${i * 20}deg` }} />)}
    </span>
  );
}
