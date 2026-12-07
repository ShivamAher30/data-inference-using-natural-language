import { ArrowRight, Play, Layers } from 'lucide-react';
import { useState } from 'react';
import Comparison from './ScanComparison';
import ScanDistribution from './ScanDistribution';
import samples from '../../../demodata/medical_samples.json';

function sampleImage(sample, processed = false) {
  if (sample.id === 'phantom' && !processed) return '/resolution-phantom.png';
  return `/demo/scans/${sample.id}${processed ? '-result' : ''}.png`;
}

const demoNotes = {
  meningioma: 'Reveal the estimated outline on this MRI slice. Run the demo to compare it with the published reference outline.',
  glioma: 'Follow the highlighted boundary, then run the demo to inspect where the estimate differs from the reference.',
  brain: 'Trace how the edge filter turns brightness changes into visible contours.',
  chest: 'Slide across the ribs and compare the separation of light and dark areas.',
  hand: 'Compare the grayscale X-ray with the two-tone mask produced by an intensity threshold.',
  foot: 'Inspect how noise reduction followed by edge detection changes fine contours.',
  phantom: 'Use the line pairs to judge how sharpening changes their boundaries.',
};

export default function MedicalDemos({ onOpen, busy }) {
  const [region, setRegion] = useState('All');
  const regions = ['All', ...new Set(samples.map(item => item.region))];
  return <section className="medical-demos scan-gallery" id="medical-demos" aria-labelledby="medical-demo-title">
    <header className="demo-heading"><div>
      <h2 id="medical-demo-title">Medical imaging demos</h2>
      <p>Choose a scan and run a question on its original pixels. Drag a divider to compare the result.</p>
    </div></header>
    <div className="demo-filters" role="group" aria-label="Filter scans by body part">
      {regions.map(item => <button key={item} className="quick-action-btn" aria-pressed={item === region}
        onClick={() => setRegion(item)}>{item}</button>)}
    </div>
    <div className="scan-demo-grid scan-catalog">
      {samples.filter(item => region === 'All' || item.region === region).map((item,i) =>
        <ScanDemo key={item.id} sample={item} featured={i === 0} busy={busy} onOpen={onOpen}/>)}
    </div>
  </section>;
}

function ScanDemo({ sample, featured, busy, onOpen }) {
  const [distribution, setDistribution] = useState(false);
  const run = text => onOpen(sample.title, sampleImage(sample), text);
  const followUp = sample.referenceSlice ? ['Compare mask overlap', 'How well do the masks overlap?']
    : sample.id === 'chest' ? ['Map locally bright detail', 'Which pixels are brighter than their neighbors?']
    : sample.id === 'hand' ? ['Fill gaps in the bright mask', 'Fill the holes in the mask']
    : ['Explore connected regions', 'Count the bright regions'];
  return <article className={'scan-theater scan-catalog-card' + (featured ? ' featured-scan' : '')}>
      <Comparison original={sampleImage(sample)} processed={sampleImage(sample,true)} playOnLoad={featured}
        resultLabel={sample.referenceSlice ? 'Model estimate' : 'Processed'}/>
      <div className="scan-story">
        <header><p className="scan-view">{sample.view}</p><h3>{sample.title}</h3></header>
        <blockquote>&ldquo;{sample.instruction}&rdquo;</blockquote>
        <p>{demoNotes[sample.id]}</p>
        <button className="primary-action" disabled={busy} onClick={() => run(sample.instruction)}>
          <Play size={15}/> Run demo</button>
        <button className="quick-action-btn" disabled={busy} onClick={() => run(followUp[1])}><Layers size={15}/>{followUp[0]}</button>
        {sample.referenceSlice && <button className="quick-action-btn" disabled={busy} onClick={() => run('Show reference outline')}>Show published outline</button>}
        {['chest','hand'].includes(sample.id) && <button className="quick-action-btn" disabled={busy}
          onClick={() => run('Measure bright regions')}>Explore connected regions</button>}
        <button className="text-action" disabled={busy} onClick={() => run('')}>Open original <ArrowRight size={14}/></button>
        {sample.source && <p className="demo-attribution"><a href={sample.source} target="_blank" rel="noreferrer">{sample.credit}</a>
          {' \u00b7 '}<a href={sample.licenseUrl} target="_blank" rel="noreferrer">{sample.license}</a></p>}
      </div>
    {!sample.referenceSlice && <button className="quick-action-btn" aria-expanded={distribution}
      onClick={() => setDistribution(!distribution)}>{distribution ? 'Hide brightness chart' : 'Compare pixel brightness'}</button>}
    {distribution && <ScanDistribution original={sampleImage(sample)} processed={sampleImage(sample,true)}/>}
  </article>;
}
