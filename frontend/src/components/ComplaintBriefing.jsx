import { useMemo, useState } from 'react';
import ChartValues from './ChartValues';

import questions from '../../../demodata/complaint_questions.json';

// The bundled sample has one record per line. Quoted descriptions can contain commas.
function regionalMetrics(csv) {
  const [header, ...lines] = csv.trim().split(/\r?\n/);
  const names = header.split(',').map(name => name.trim());
  const region = names.indexOf('region');
  const hours = names.indexOf('first_response_hours');
  const breach = names.indexOf('is_sla_breached');
  const groups = new Map();
  for (const line of lines) {
    const cells = Array.from(line.matchAll(/(?:^|,)[ \t]*(?:"((?:[^"]|"")*)"[ \t]*|([^,]*))/g),
      match => (match[1] ?? match[2]).trim());
    const name = cells[region].trim();
    const group = groups.get(name) || { name, count: 0, sum: 0, replies: 0, missed: 0 };
    group.count++;
    const wait = cells[hours].trim();
    if (wait && Number.isFinite(Number(wait))) {
      group.sum += Number(wait);
      group.replies++;
    }
    if (cells[breach].trim() === 'Yes') group.missed++;
    groups.set(name, group);
  }
  return [...groups.values()].map(g => ({
    ...g, hours: Number((g.sum / g.replies).toFixed(2)), rate: Number((100 * g.missed / g.count).toFixed(2)),
  }));
}

export default function ComplaintBriefing({ csv }) {
  const regions = useMemo(() => regionalMetrics(csv), [csv]);
  const [step, setStep] = useState(0);
  const { field, prompt, unit } = questions[step];
  const ranked = [...regions].sort((a,b) => b[field] - a[field]);
  const first = ranked[0];
  const total = regions.reduce((n,r) => n + r.count, 0);
  const answers = [
    `${first.name} logged ${first.count} of ${total} cases. Use this ranking to plan coverage for the busiest queue.`,
    `${first.name} averaged ${first.hours} hours to first reply. ${ranked[1].name} followed at ${ranked[1].hours} hours. Review both queues when investigating delays.`,
    `${first.name} missed its target on ${first.missed} of ${first.count} cases (${first.rate}%). Start the service review there and inspect the individual cases.`,
  ];
  const limit = field === 'rate' ? 100 : Math.ceil(first[field] / (field === 'count' ? 25 : 5)) * (field === 'count' ? 25 : 5);
  return <div className="complaint-briefing">
    <div className="brief-questions" role="group" aria-label="Demo chat questions">
      {questions.map((q,i) => <button key={q.field} aria-pressed={i === step}
        className="quick-action-btn" onClick={() => setStep(i)}>{q.title}</button>)}
    </div>
    <div className="brief-exchange" aria-live="polite">
      <p><strong>Support manager</strong>{prompt}</p>
      <p><strong>Talk-to-Data</strong>{answers[step]}</p>
    </div>
    <figure className="brief-chart" key={field}>
      <figcaption>{unit} by region</figcaption>
      {ranked.map((r,i) => <div className="brief-row" key={r.name}>
        <span>{r.name}</span><div className="brief-track"><i style={{width: `${100*r[field]/limit}%`, '--bar-delay': `${i*45}ms`}} /></div>
        <b>{r[field]}{field === 'rate' ? '%' : ''}</b>
      </div>)}
      <div className="brief-scale"><span>0</span><span>{limit} {field === 'hours' ? 'hours' : field === 'rate' ? '%' : 'cases'}</span></div>
    </figure>
    <ChartValues data={ranked} columns={[{key:'name', label:'Region'}, {key:field,label:unit}, ...(field === 'rate' ? [{key:'missed', label:'Breaches'}, {key:'count', label:'Cases'}] : [])]} />
    {step < 2 && <button className="brief-next quick-action-btn" onClick={() => setStep(step+1)}>Ask next: {questions[step+1].prompt}</button>}
  </div>;
}
