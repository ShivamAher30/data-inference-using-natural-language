import { useEffect, useRef, useState } from 'react';
import { ChevronsLeftRight, Play } from 'lucide-react';

export default function Comparison({ original, processed, width, height, resultLabel = 'Processed', playOnLoad = false }) {
  const [position, setPosition] = useState(50);
  const [ratio, setRatio] = useState(1);
  const frame = useRef(null);
  const loaded = useRef(new Set());
  function ready(side) {
    if (loaded.current.has(side)) return;
    loaded.current.add(side);
    if (playOnLoad && loaded.current.size === 2) reveal();
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function reveal() {
    cancelAnimationFrame(frame.current);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setPosition(0);
      return;
    }
    const start = performance.now();
    setPosition(100);
    function animate(time) {
      const progress = Math.min(1, (time - start) / 1800);
      setPosition(Math.round(50 * (1 + Math.cos(Math.PI * progress))));
      if (progress < 1) frame.current = requestAnimationFrame(animate);
    }
    frame.current = requestAnimationFrame(animate);
  }
  return <figure className="wipe-comparison">
    <figcaption><span>Original</span><button type="button" onClick={reveal}><Play size={13}/> Reveal edit</button><span>{resultLabel}</span></figcaption>
    <div className="wipe-viewport">
      <div className="wipe-frame" style={{ '--image-ratio': width && height ? width / height : ratio }}>
        <img src={processed} alt={resultLabel} onLoad={() => ready('processed')}/>
        <img src={original} alt="Original display" onLoad={e => { setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight); ready('original'); }} style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}/>
        <div className="wipe-divider" style={{ left: `${position}%` }}><ChevronsLeftRight size={22}/></div>
        <input type="range" min="0" max="100" value={position} aria-label="Compare original and processed image"
          aria-valuetext={`${position}% original, ${100 - position}% processed`}
          onChange={e => { cancelAnimationFrame(frame.current); setPosition(Number(e.target.value)); }}/>
      </div>
    </div>
  </figure>;
}

