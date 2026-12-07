import { useState } from 'react';

export default function ScanInterview({ result, submit, busy }) {
  const profile = result.profile;
  const [choice, setChoice] = useState(null);
  if (!profile) return null;
  const measured = result.history.at(-1)?.startsWith('Measure bright regions');
  const compared = result.annotation?.kind === 'comparison';
  const threshold = choice ?? profile.otsu;
  const submitButton = (title, command) => <button className="quick-action-btn" disabled={busy}
    onClick={() => submit(command)}>{title}</button>;
  return <section className="tumor-tools" aria-label="Guided image analysis">
    <h2>Original image measurements</h2>
    <p>{result.width} × {result.height} · {profile.pixels.toLocaleString()} pixels.
      {' '}Brightness spans {profile.p05} to {profile.p95} between the 5th and 95th percentiles on the 0–255 display scale.</p>
    {profile.referencePixels != null && <p>Published mask: {profile.referencePixels.toLocaleString()} pixels
      {' '}({(100*profile.referencePixels/profile.pixels).toFixed(2)}% of this sample slice).</p>}
    <h3>{compared ? 'Which outline would you like to inspect?' : measured
      ? 'How does the selection change with a different cutoff?' : 'What would you like to investigate?'}</h3>
    <div className="flex flex-wrap gap-2">
      {submitButton('Show brightness distribution', 'Show histogram')}
      {submitButton('Find connected bright regions (Otsu)', 'Measure bright regions')}
      {submitButton('Which pixels are brighter than their neighbors?', 'Map local brightness')}
      {submitButton('How many enclosed gaps does the bright mask contain?', 'Fill enclosed gaps')}
      {result.tumorMode === 'reference' && (compared ? <>
        {submitButton('Inspect model outline', 'Circle the tumor')}
        {submitButton('Inspect published outline', 'Show reference outline')}
      </> : submitButton('How closely do the masks overlap?', 'Compare masks'))}
    </div>
    <label>Try a brightness cutoff
      <input aria-label="Brightness cutoff" type="range" min="0" max="255" value={threshold}
        disabled={busy} onChange={e => setChoice(Number(e.target.value))}/>
      <output>{threshold}</output>
    </label>
    <p>Each trial uses the original display. Pixels brighter than the cutoff appear white.</p>
    <div>{submitButton('Measure at this cutoff', 'Measure bright regions at '+threshold)}</div>
  </section>;
}
