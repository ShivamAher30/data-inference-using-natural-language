import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Download, History, ImagePlus, Loader2, RotateCcw, Undo2, Upload, X } from 'lucide-react';
import Comparison from './ScanComparison';
import MedicalDemos from './MedicalDemos';
import ScanInterview from './ScanInterview';

const EXAMPLES = ['Enhance contrast', 'Reduce noise', 'Show edges', 'Create a mask', 'Show histogram'];
const QUESTION_EXAMPLES = [
  'Could you make this scan brighter for me?',
  'Make this X-ray easier to see',
  'Clean up the noise, then trace the edges',
  'Which pixels are brighter than their neighbors?',
  'How many bright regions are there?',
  'Highlight pixels brighter than 120',
  'How many enclosed gaps does the bright mask contain?',
  'How large is the mask?',
  'What do you see in this scan?',
];

function Histogram({ counts }) {
  // Combine four adjacent intensities for a readable 64-bar display.
  const bins = Array.from({ length: 64 }, (_, i) => counts.slice(i * 4, i * 4 + 4).reduce((a, b) => a + b));
  const peak = Math.max(...bins);
  return (
    <figure className="rounded-xl bg-surfaceContainer p-4">
      <figcaption className="mb-3 text-sm">Intensity histogram <span className="text-xs text-textDim">· pixel count</span></figcaption>
      <div className="medical-histogram flex items-end gap-px border-b border-outline" role="img" aria-label={`Display intensities 0 to 255. Largest four-level bin contains ${peak} pixels.`}>
        {bins.map((count, i) => <div key={i} className="histogram-bin flex-1 bg-primary" style={{ height: `${100 * count / (peak || 1)}%` }} title={`${i * 4}–${i * 4 + 3}: ${count} pixels`} />)}
      </div>
      <div className="flex justify-between pt-1 text-xs text-textDim"><span>0 · dark</span><span>255 · bright</span></div>
    </figure>
  );
}

function Preview({ label, src }) {
  return (
    <figure className="overflow-hidden rounded-xl border border-outline/40 bg-surfaceLowest">
      <figcaption className="px-4 py-2 text-xs text-textMuted">{label}</figcaption>
      <img src={src} alt={label} className="h-56 sm:h-72 w-full bg-black object-contain" />
    </figure>
  );
}

export default function MedicalImaging({ workspace, onOpen }) {
  const { scan, log, busy, error, ask, close } = workspace;
  const [query, setQuery] = useState('');
  const [dragging, setDragging] = useState(false);
  const [comparison, setComparison] = useState('pair');
  const [confirmedVersion, setConfirmedVersion] = useState(null);
  const picker = useRef(null);
  const heading = useRef(null);
  const [sampleError, setSampleError] = useState('');
  const [loadingSample, setLoadingSample] = useState(false);
  const working = busy || loadingSample;

  async function openSample(title, url, instruction) {
    setLoadingSample(true);
    setSampleError('');
    setQuery('');
    setComparison('pair');
    heading.current?.focus();
    heading.current?.scrollIntoView({ block: 'center' });
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error('Sample could not be loaded');
      await onOpen([new File([await res.blob()], `${title}.png`, { type: 'image/png' })], instruction);
    } catch {
      setSampleError('The sample could not be loaded. Please try again.');
    } finally {
      setLoadingSample(false);
    }
  }
  const result = scan?.result;
  const confirmed = result?.brainMriConfirmed || (scan && confirmedVersion === scan.version);
  const annotation = result?.annotation;
  const outcome = {reference:'Published outline', model:'Model estimate', comparison:'Mask overlap'}[annotation?.kind] || 'Processed image';
  const edited = result?.history.length > 0;
  const more = ['Threshold at 120', 'Image statistics', 'Sharpen', 'Grayscale', 'Invert', 'Blur', 'Equalize histogram'];
  if (result?.format === 'DICOM') more.unshift('Window center 40 width 400');

  async function submit(text) {
    if (!text.trim() || working || !scan) return;
    if (await ask(text.trim(), Boolean(confirmed))) setQuery(draft => draft === text ? '' : draft);
  }

  return (
    <section className="work-page imaging-page min-h-full" aria-labelledby="imaging-title"
      onDragOver={e => { e.preventDefault(); setDragging(true); }}
      onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
      onDrop={e => {
        e.preventDefault();
        setDragging(false);
        if (!working && e.dataTransfer.files.length) {
          setSampleError('');
          onOpen(e.dataTransfer.files);
        }
      }}>
      <input ref={picker} className="hidden" type="file" aria-label="Choose a medical image"
        accept=".png,.jpg,.jpeg,.tif,.tiff,.dcm,.dicom,application/dicom"
        onChange={e => {
          setSampleError('');
          if (!working && e.target.files.length) onOpen(e.target.files);
          e.target.value = '';
        }} />
      <div className="flex items-start justify-between gap-3">
        <div className="page-heading">
          <h1 id="imaging-title" ref={heading} tabIndex={-1}>Medical imaging</h1>
          <p>Process scan images with plain-language instructions and compare the results.</p>
        </div>
        {scan && <button className="quick-action-btn shrink-0" aria-label="Close image" disabled={working} onClick={close}><X size={15} /> Close</button>}
      </div>
      {!scan && <button onClick={() => picker.current.click()} disabled={working}
        className={`scan-intake ${dragging ? 'drag-over' : ''}`}>
        <Upload size={24}/>
        <span className="scan-intake-label">
          <strong>Drop a medical image here</strong>
          <small>PNG, JPEG, TIFF or single-frame grayscale DICOM · 32 MiB max</small>
        </span>
        <span className="primary-action">Choose image</span>
      </button>}
      {working && <p role="status" className="flex items-center gap-2 text-sm text-textMuted"><Loader2 size={15} className="animate-spin" /> Processing image…</p>}
      {(sampleError || (!scan && error)) && <p role="alert" className="rounded-lg bg-error/10 p-3 text-sm text-error">{sampleError || error}</p>}
      {scan && <>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0"><p className="truncate text-sm font-semibold">{scan.name}</p>
            <p className="text-xs text-textDim">{result.format} · {result.width} × {result.height} px</p></div>
          <div className="flex flex-wrap gap-2">
            <button className="quick-action-btn" disabled={working} onClick={() => picker.current.click()}><ImagePlus size={14} /> Replace image</button>
            <a className="quick-action-btn" href="#medical-demos"><ArrowDown size={14}/> Browse demos</a>
          </div>
        </div>
        {edited && <div className="compare-mode" role="group" aria-label="Comparison view">
          <button aria-pressed={comparison === 'pair'} onClick={() => setComparison('pair')}>Side by side</button>
          <button aria-pressed={comparison === 'wipe'} onClick={() => setComparison('wipe')}>Swipe comparison</button>
        </div>}
        {edited && comparison === 'wipe' ? <Comparison original={scan.original} processed={result.preview} width={result.width} height={result.height}/> :
        <div className={edited ? 'grid gap-3 sm:grid-cols-2' : ''}>
          <Preview label="Original display" src={scan.original} />
          {edited && <Preview label={outcome} src={result.preview} />}
        </div>}
        {['reference','confirm'].includes(result.tumorMode) && <section className="tumor-tools" aria-label="Tumor outlining">
          <div><h2>Brain MRI tumor outline</h2>
            <p>Explore one contrast-enhanced T1 slice. The research model can miss tumors or mark healthy tissue.</p></div>
          {result.tumorMode === 'confirm' && !result.brainMriConfirmed && <label>
            <input type="checkbox" checked={Boolean(confirmed)} onChange={e => setConfirmedVersion(e.target.checked ? scan.version : null)}/>
            This is a contrast-enhanced T1 brain MRI slice</label>}
          <div className="flex flex-wrap gap-2">
            <button className="quick-action-btn" disabled={working || !confirmed || annotation?.kind === 'model'} onClick={() => submit('Circle the tumor')}>Circle the tumor</button>
            {result.tumorMode === 'reference' && <button className="quick-action-btn" disabled={working || annotation?.kind === 'reference'} onClick={() => submit('Show reference outline')}>Show reference outline</button>}
          </div>
          {annotation?.kind === 'comparison' ? <p aria-live="polite">
            Green: both ({annotation.sharedPixels.toLocaleString()} px) · Amber: model only ({annotation.modelOnly.toLocaleString()} px) · Cyan: reference only ({annotation.referenceOnly.toLocaleString()} px).
            {' '}Dice overlap: {annotation.dice.toFixed(3)} on this slice.
          </p> : annotation && <p className="outline-key" aria-live="polite"><i className={annotation.kind}/>{outcome} · {annotation.regions} outlined {annotation.regions === 1 ? 'region' : 'regions'} · {annotation.areaPixels.toLocaleString()} px</p>}
        </section>}
        <div key={scan.version} aria-live="polite" className="space-y-2 edit-feedback">
          {scan.query && <p className="text-xs text-textDim">{scan.query}</p>}
          <p className="text-sm text-textMain">{result.response}</p>
          {edited && <p className="text-xs text-textMuted">{result.history.join(' → ')}</p>}
          {result.histogram && <Histogram counts={result.histogram} />}
        </div>
        <ScanInterview key={scan.original} result={result} busy={working} submit={submit}/>
        <form onSubmit={e => { e.preventDefault(); submit(query); }} className="space-y-2">
          <label htmlFor="image-instruction" className="text-sm font-medium">Ask about this image or describe an edit</label>
          <div className="input-bar flex items-center gap-2 p-1.5">
            <input id="image-instruction" className="min-w-0 flex-1 bg-transparent p-2 text-sm outline-none" maxLength={300}
              placeholder="Reduce noise, then show edges" value={query} onChange={e => setQuery(e.target.value)} />
            <button type="submit" aria-label="Apply image instruction" disabled={working || !query.trim()}
              className="rounded-lg bg-primary p-2 text-onPrimary disabled:opacity-40"><ArrowUp size={16} /></button>
          </div>
          {error && <div role="alert" className="demo-alert">{error}</div>}
          <div className="flex flex-wrap gap-2">{EXAMPLES.map(text =>
            <button key={text} type="button" className="quick-action-btn" disabled={working} onClick={() => submit(text)}>{text}</button>)}</div>
          <details className="image-question-examples" open={error ? true : undefined}>
            <summary>Try a question in plain English</summary>
            <div className="prompt-list">{QUESTION_EXAMPLES.map(text =>
              <button key={text} type="button" disabled={working} onClick={() => { setQuery(text); submit(text); }}>{text}</button>)}</div>
          </details>
          <details className="text-xs text-textDim">
            <summary className="cursor-pointer py-1">More commands</summary>
            <div className="mt-1 flex flex-wrap gap-2">{more.map(text =>
              <button key={text} type="button" className="quick-action-btn" disabled={working} onClick={() => submit(text)}>{text}</button>)}</div>
          </details>
        </form>
        <div className="flex flex-wrap gap-2">
          {edited && <>
            <button className="quick-action-btn" disabled={working} onClick={() => submit('Undo')}><Undo2 size={14} /> Undo</button>
            <button className="quick-action-btn" disabled={working} onClick={() => submit('Reset')}><RotateCcw size={14} /> Reset</button>
          </>}
          <a className="quick-action-btn" href={result.preview} download={annotation ? `brain-mri-${annotation.kind}-outline.png` : 'image-result.png'}><Download size={14} /> Download PNG</a>
        </div>
      </>}
      {log.length > 0 && <details className="image-log">
        <summary><History size={16}/> Processing history <span>{log.length}</span></summary>
        <ol>{log.map((entry, i) => <li key={i}><small>{entry.name}</small><strong>{entry.query}</strong><p>{entry.response}</p></li>)}</ol>
      </details>}
      <MedicalDemos onOpen={openSample} busy={working}/>
      <p className="clinical-note">For image exploration. Clinical interpretation requires a qualified reader.</p>
    </section>
  );
}
