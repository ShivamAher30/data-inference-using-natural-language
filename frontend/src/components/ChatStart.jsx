import { ArrowRight, FileSpreadsheet, ScanLine, Upload } from 'lucide-react';

const prompts = ['Summarize this data', 'Show key trends', 'Compare segments', 'Find outliers'];

export default function ChatStart({ hasData, hasRag, openExplorer, chooseFile, openImaging, ask, busy }) {
  const ready = hasData || hasRag;
  return <section className="work-page">
    <header className="page-heading">
      <h1>{ready ? 'Data chat' : 'Analysis workspace'}</h1>
      <p>{ready ? 'Ask a question about your sources.' : 'Explore a dataset, query a document, or process a medical image.'}</p>
    </header>
    {ready ? <div className="prompt-list">{prompts.map(prompt =>
      <button key={prompt} onClick={() => ask(prompt)} disabled={busy}>{prompt}<ArrowRight size={16}/></button>)}</div> :
      <div className="start-grid">
        <div className="sheet-card">
          <FileSpreadsheet className="section-icon" size={23}/>
          <h2>Work with data</h2>
          <p>Upload a spreadsheet or document to start asking questions.</p>
          <button className="primary-action" onClick={chooseFile} disabled={busy}><Upload size={15}/> Add a source</button>
          <button className="text-action" onClick={openExplorer}>
            Browse sample datasets <ArrowRight size={14}/>
          </button>
        </div>
        <button onClick={openImaging} className="imaging-link">
          <div className="phantom-strip"><img src="/resolution-phantom.png" alt="Grayscale resolution phantom"/></div>
          <div className="imaging-link-body"><ScanLine size={19}/><h2>Medical imaging</h2><ArrowRight size={18}/></div>
          <p>Filter, measure and compare scan images.</p>
        </button>
      </div>}
  </section>;
}
