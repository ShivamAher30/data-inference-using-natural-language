import { ArrowRight, Upload } from 'lucide-react';
import { useEffect, useState } from 'react';
import complaintsUrl from '../../../demodata/customer_complaints_demo_500_rows.csv?url';
import ChartRenderer from './ChartRenderer';
import ComplaintBriefing from './ComplaintBriefing';
import ChartValues from './ChartValues';

import { tableFile, months, retailSalesFile } from '../demoDatasets';

const deliveries = [
  ['2025-05-01', 'Standard', 84], ['2025-05-01', 'Express', 35], ['2025-05-01', 'Pickup', 21],
  ['2025-05-08', 'Standard', 92], ['2025-05-08', 'Express', 46], ['2025-05-08', 'Pickup', 18],
  ['2025-05-15', 'Standard', 96], ['2025-05-15', 'Express', 51], ['2025-05-15', 'Pickup', 29],
  ['2025-05-22', 'Standard', 128], ['2025-05-22', 'Express', 57], ['2025-05-22', 'Pickup', 33],
];

const demos = [
  {
    id: 'complaints',
    name: 'Customer complaints',
    chart: 'Customer support shift briefing',
    detail: 'Demo chat ? A support manager has 500 cases and one shift to plan. Choose a question to see where staffing or service needs attention.',
    axis: 'Complaints',
    group: 'Region',
    type: 'bar',
    keys: ['Complaints'],
  },
  {
    id: 'sales',
    name: 'Retail sales',
    chart: 'Monthly sales by channel',
    detail: 'Track online and in-store revenue from January to June in USD.',
    axis: 'Revenue (USD)',
    group: 'Month',
    type: 'line',
    keys: ['Online', 'In store'],
    data: months.map(([, name, online, store]) => ({ name, Online: online, 'In store': store })),
    file: retailSalesFile,
  },
  {
    id: 'deliveries',
    name: 'Order fulfillment',
    chart: 'Share of orders by delivery method',
    detail: 'Sum weekly order volumes for each delivery method.',
    group: 'Delivery method',
    type: 'pie',
    keys: ['Orders'],
    data: [...new Set(deliveries.map(([, method]) => method))].map(name => ({
      name,
      Orders: deliveries.reduce((total, [, method, count]) => total + (name === method ? count : 0), 0),
    })),
    file: () => tableFile('sample-order-fulfillment.csv', ['week', 'delivery_method', 'orders'], deliveries),
  },
];

export default function ExplorerDemos({ onUpload, chooseFile, busy, hasData }) {
  const [complaints, setComplaints] = useState(null);
  const [complaintsError, setComplaintsError] = useState(false);
  useEffect(() => {
    const request = new AbortController();
    async function load() {
      try {
        const response = await fetch(complaintsUrl, { signal: request.signal });
        if (!response.ok) throw new Error('Sample dataset unavailable');
        const csv = await response.text();
        if (!request.signal.aborted) setComplaints(csv);
      } catch {
        if (!request.signal.aborted) setComplaintsError(true);
      }
    }
    load();
    return () => request.abort();
  }, []);

  const examples = demos.map(demo => demo.id === 'complaints' ? {
    ...demo,
    data: complaints,
    file: () => new File([complaints], 'sample-complaints.csv', { type: 'text/csv' }),
  } : demo);

  return (
    <section className="work-page explorer-demos" aria-labelledby="explorer-demo-title">
      <header className="demo-heading">
        <div className="page-heading">
          <h1 id="explorer-demo-title">Data Explorer demos</h1>
          <p>Preview charts from sample datasets, then open one to explore its rows and build your own views.</p>
        </div>
        <button className="quick-action-btn shrink-0" onClick={chooseFile} disabled={busy}>
          <Upload size={15}/> Upload a dataset
        </button>
      </header>
      <div className="data-demo-list">
        {examples.map(demo => (
          <article key={demo.id} className="demo-card">
            <header className="data-demo-caption">
              <div>
                <p>{demo.name}</p>
                <h2>{demo.chart}</h2>
                <p>{demo.detail}</p>
              </div>
              <button className="primary-action shrink-0" disabled={busy || !demo.data} onClick={() => onUpload(demo.file())}
                aria-label={`Open ${demo.name} dataset`}>
                Open dataset <ArrowRight size={15}/>
              </button>
            </header>
            {demo.id === 'complaints' && complaints ? <ComplaintBriefing csv={complaints}/> : demo.data ? <>
              <div className="data-demo-chart">
              {demo.axis && <p className="chart-axis-title">{demo.axis}</p>}
              <ChartRenderer data={demo.data} chartType={demo.type} chartKeys={demo.keys} height={238}/>
              </div>
              <ChartValues data={demo.data}
                columns={[{ key: 'name', label: demo.group }, ...demo.keys.map(key => ({ key, label: key }))]}/>
            </> : <p className="chart-empty" role={complaintsError ? 'alert' : 'status'}>
              {complaintsError ? 'The complaints sample could not be loaded.' : 'Loading complaints sample…'}
            </p>}
          </article>
        ))}
      </div>
      {hasData && <p className="demo-footnote">Opening a demo makes it the current dataset. Your chat history stays available.</p>}
    </section>
  );
}
