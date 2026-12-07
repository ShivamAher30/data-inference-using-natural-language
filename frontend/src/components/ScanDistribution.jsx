import { useEffect, useState } from 'react';
import ChartRenderer from './ChartRenderer';

async function brightnessBins(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  context.drawImage(image, 0, 0);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  const bins = Array(16).fill(0);
  // Both previews are grayscale, so a single colour channel gives the display intensity.
  for (let i = 0; i < data.length; i += 4) bins[data[i] >> 4]++;
  return bins.map(count => Number((100 * count / (canvas.width * canvas.height)).toFixed(2)));
}

export default function ScanDistribution({ original, processed }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    Promise.all([brightnessBins(original), brightnessBins(processed)]).then(([before, after]) => {
      if (active) setData(before.map((value, i) => ({
        name: `${16*i}–${16*i+15}`, Original: value, Processed: after[i],
      })));
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [original, processed]);
  return <figure className="scan-distribution">
    <figcaption>Pixel brightness before and after</figcaption>
    <p>Share of display pixels (%) by brightness, from dark (0) to bright (255).</p>
    {data ? <ChartRenderer data={data} chartType="line" chartKeys={['Original', 'Processed']} height={232}/>
      : <p role="status">{error ? 'The preview images could not be measured.' : 'Measuring display pixels…'}</p>}
  </figure>;
}
