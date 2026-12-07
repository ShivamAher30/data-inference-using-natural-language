import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Send, MessageSquare, ArrowDown,
  PanelLeft, ChevronRight,
} from 'lucide-react';
import Sidebar from './components/Sidebar';
import ChatMessage from './components/ChatMessage';
import DataExplorer from './components/DataExplorer';
import ExplorerDemos from './components/ExplorerDemos';
import MedicalImaging from './components/MedicalImaging';
import useMedicalImage from './useMedicalImage';
import {
  uploadFile, uploadAudio, uploadPDF, uploadImage, uploadText,
  sendQuery, quickAction, clearChat, clearRagData, healthCheck,
  getRagFiles, exportCSV, exportPDF, generateChart, togglePrivacy,
} from './api';

import ChatStart from './components/ChatStart';
import complaintQuestions from '../../demodata/complaint_questions.json';
import retailQuestions from '../../demodata/retail_questions.json';
import { retailSalesFile } from './demoDatasets';
import complaintsUrl from '../../demodata/customer_complaints_demo_500_rows.csv?url';
import AppearanceSwitch from './components/AppearanceSwitch';
import { restoreWorkspace, saveNotice } from './workspaceApi';

const TAB_NAMES = { chat: 'Data chat', explorer: 'Data explorer', medical: 'Medical imaging' };

function scrollToLatest(element) {
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
  element?.scrollIntoView({ behavior: motion, block: 'end' });
}

export default function App({ initial }) {
  // ── State ──
  const [messages, setMessages] = useState(initial.messages);
  const [query, setQuery] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [schema, setSchema] = useState(initial.upload?.schema || null);
  const [uploadResult, setUploadResult] = useState(initial.upload);
  const [ragResults, setRagResults] = useState(initial.ragResults);
  const [ragFiles, setRagFiles] = useState(null);
  const [routingMode, setRoutingMode] = useState('Auto-Detect');
  const [maskSensitive, setMaskSensitive] = useState(initial.maskSensitive);
  const [backendStatus, setBackendStatus] = useState('checking');
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  const [activeTab, selectTab] = useState(() => {
    const tab = new URLSearchParams(location.search).get('workspace');
    return Object.hasOwn(TAB_NAMES, tab) ? tab : 'chat';
  });
  const [explorerView, setExplorerView] = useState(initial.upload ? 'dataset' : 'demos');
  const [uploadError, setUploadError] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const imaging = useMedicalImage(initial);
  const restoreImage = imaging.restore;
  const busy = isProcessing || isUploading || imaging.busy;
  const revision = useRef(initial.revision);
  const sourcePicker = useRef(null);
  const setActiveTab = useCallback(tab => {
    selectTab(tab);
    setSidebarOpen(false);
    const url = new URL(location.href);
    url.searchParams.set('workspace', tab);
    url.hash = '';
    history.replaceState(null, '', url);
  }, []);
  function openMedicalFiles(files, instruction) {
    setSidebarOpen(false);
    setActiveTab('medical');
    return imaging.open(files, instruction);
  }

  const chatEndRef = useRef(null);
  const chatContainerRef = useRef(null);
  const inputRef = useRef(null);

  // ── Health Check ──
  useEffect(() => {
    let active = true;
    let timer;
    async function check() {
      try {
        const res = await healthCheck();
        if (!active) return;
        setBackendStatus(res.status === 'ok' ? 'online' : 'offline');
        if (!busy && res.status === 'ok' && res.revision !== revision.current) {
          const saved = await restoreWorkspace();
          if (!active) return;
          setMessages(saved.messages);
          setUploadResult(saved.upload);
          setSchema(saved.upload?.schema || null);
          setRagResults(saved.ragResults);
          setMaskSensitive(saved.maskSensitive);
          restoreImage(saved);
          revision.current = saved.revision;
        }
      } catch {
        if (active) setBackendStatus('offline');
      } finally {
        if (active) timer = setTimeout(check, 5000);
      }
    }
    check();
    return () => { active = false; clearTimeout(timer); };
  }, [busy, restoreImage]);

  // ── Load RAG files on mount ──
  useEffect(() => {
    const loadRagFiles = async () => {
      try {
        const files = await getRagFiles();
        setRagFiles(files);
      } catch {
        // Backend may not be up yet
      }
    };
    loadRagFiles();
    const interval = setInterval(loadRagFiles, 30000);
    return () => clearInterval(interval);
  }, []);

  // ── Auto-scroll ──
  useEffect(() => {
    if (chatEndRef.current) {
      scrollToLatest(chatEndRef.current);
    }
  }, [messages]);

  // ── Scroll detection ──
  const handleScroll = useCallback(() => {
    if (!chatContainerRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = chatContainerRef.current;
    setShowScrollBtn(scrollHeight - scrollTop - clientHeight > 100);
  }, []);

  const scrollToBottom = () => {
    scrollToLatest(chatEndRef.current);
  };

  // ── File Upload (CSV/Excel) ──
  const handleUpload = useCallback(async (file, destination = 'explorer') => {
    setIsUploading(true);
    setUploadError('');
    try {
      const result = await uploadFile(file);
      setUploadResult({ rows: result.rows, columns: result.columns, filename: file.name });
      if (result.schema) setSchema(result.schema);
      setExplorerView('dataset');
      setActiveTab(destination);
      return result;
    } catch (err) {
      setUploadError(err.message);
      await saveNotice(`Upload failed: ${err.message}`, 'error').catch(() => {});
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `Upload failed: ${err.message}`,
        intent: 'error',
      }]);
    } finally {
      setIsUploading(false);
    }
  }, [setActiveTab]);

  // ── RAG File Upload (Audio, PDF, Image, Text) ──
  const handleRagUpload = useCallback(async (file, category) => {
    setIsUploading(true);
    try {
      let result;
      switch (category) {
        case 'audio':
          result = await uploadAudio(file);
          break;
        case 'pdf':
          result = await uploadPDF(file);
          break;
        case 'image':
          result = await uploadImage(file);
          break;
        case 'text':
          result = await uploadText(file);
          break;
        default:
          throw new Error(`Unknown file category: ${category}`);
      }

      setRagResults(prev => [result, ...prev].slice(0, 10));

      // Refresh RAG files list
      try {
        const files = await getRagFiles();
        setRagFiles(files);
      } catch {
        // The periodic refresh will retry the file list.
      }

      // Show success message in chat
      setActiveTab('chat');
      setMessages(prev => [...prev, { role: 'assistant', content: result.message, intent: 'rag' }]);
    } catch (err) {
      await saveNotice(`Failed to process ${file.name}: ${err.message}`, 'error').catch(() => {});
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `Failed to process ${file.name}: ${err.message}`,
        intent: 'error',
      }]);
    } finally {
      setIsUploading(false);
    }
  }, [setActiveTab]);

  // ── Send Query ──
  const handleSend = useCallback(async (overrideQuery, mode = routingMode) => {
    const q = overrideQuery || query.trim();
    if (!q || isProcessing) return;

    // Switch to chat tab when sending a query
    setActiveTab('chat');

    const userMsg = { role: 'user', content: q };
    const loadingMsg = { role: 'assistant', content: '', loading: true };

    setMessages(prev => [...prev, userMsg, loadingMsg]);
    setQuery('');
    setIsProcessing(true);

    try {
      // Detect if user is asking for a chart/graph specifically
      const chartKeywords = ['chart', 'graph', 'plot', 'visualize', 'visualization', 'draw', 'diagram'];
      const isChartRequest = chartKeywords.some(k => q.toLowerCase().includes(k));

      let result;
      if (isChartRequest && schema) {
        // Use the dedicated chart generation endpoint
        result = await generateChart(q);
        if (result.success) {
          result.intent = 'chart';
          result.trust_layer = { intent: 'chart', pandas_code: result.pandas_code };
        } else {
          // Fall back to regular query
          result = await sendQuery(q, mode);
        }
      } else {
        result = await sendQuery(q, mode);
      }

      setMessages(prev => {
        const updated = [...prev];
        const slot = updated.indexOf(loadingMsg);
        if (slot === -1) return prev;
        updated[slot] = {
          role: 'assistant',
          content: result.response,
          intent: result.intent,
          chart_data: result.chart_data,
          chart_type: result.chart_type,
          chart_keys: result.chart_keys,
          table_data: result.table_data,
          trust_layer: result.trust_layer,
          cached: result.cached,
        };
        return updated;
      });
    } catch (err) {
      await saveNotice(`Error: ${err.message}`, 'error', q).catch(() => {});
      setMessages(prev => {
        const updated = [...prev];
        const slot = updated.indexOf(loadingMsg);
        if (slot === -1) return prev;
        updated[slot] = {
          role: 'assistant',
          content: `Error: ${err.message}`,
          intent: 'error',
        };
        return updated;
      });
    } finally {
      setIsProcessing(false);
      inputRef.current?.focus();
    }
  }, [query, isProcessing, routingMode, schema, setActiveTab]);

  async function startDemoChat(kind) {
    if (busy) return;
    setIsUploading(true);
    setUploadError('');
    try {
      let file;
      const questions = kind === 'retail' ? retailQuestions : complaintQuestions;
      if (kind === 'retail') file = retailSalesFile();
      else {
        const sample = await fetch(complaintsUrl);
        if (!sample.ok) throw new Error('The complaints sample could not be loaded.');
        file = new File([await sample.blob()], 'sample-complaints.csv', { type: 'text/csv' });
      }
      if (await handleUpload(file, 'chat')) await handleSend(questions[0].prompt, 'Structured (CSV)');
    } catch (err) {
      setUploadError(err.message);
    } finally {
      setIsUploading(false);
    }
  }

  // ── Quick Action ──
  const handleQuickAction = useCallback(async (action) => {
    if (isProcessing) return;

    setActiveTab('chat');
    const labels = { summary: 'Summary', anomaly: 'Anomaly Detection', insights: 'Insights' };
    const userMsg = { role: 'user', content: `Quick Action: ${labels[action] || action}` };
    const loadingMsg = { role: 'assistant', content: '', loading: true };

    setMessages(prev => [...prev, userMsg, loadingMsg]);
    setIsProcessing(true);

    try {
      const result = await quickAction(action);
      setMessages(prev => {
        const updated = [...prev];
        const slot = updated.indexOf(loadingMsg);
        if (slot === -1) return prev;
        updated[slot] = {
          role: 'assistant',
          content: result.response,
          intent: result.intent,
          chart_data: result.chart_data,
          chart_type: result.chart_type,
          trust_layer: result.trust_layer,
        };
        return updated;
      });
    } catch (err) {
      await saveNotice(`Error: ${err.message}`, 'error', userMsg.content).catch(() => {});
      setMessages(prev => {
        const updated = [...prev];
        const slot = updated.indexOf(loadingMsg);
        if (slot === -1) return prev;
        updated[slot] = {
          role: 'assistant',
          content: `Error: ${err.message}`,
          intent: 'error',
        };
        return updated;
      });
    } finally {
      setIsProcessing(false);
    }
  }, [isProcessing, setActiveTab]);

  // ── Clear ──
  const handleClear = useCallback(async () => {
    await clearChat();
    setMessages([]);
  }, []);

  // ── Clear RAG Data ──
  const handleClearRag = useCallback(async () => {
    try {
      await clearRagData();
      // Refresh RAG files list to reflect cleared state
      const files = await getRagFiles();
      setRagFiles(files);
      setRagResults([]);
      setMessages(prev => [...prev, {role: 'assistant', content: 'Knowledge base cleared.', intent: 'rag'}]);
    } catch (err) {
      setMessages(prev => [...prev, {
        role: 'assistant',
        content: `Failed to clear RAG data: ${err.message}`,
        intent: 'error',
      }]);
    }
  }, []);

  // ── Export ──
  const handleExportCSV = useCallback(async () => {
    try {
      await exportCSV();
    } catch (err) {
      alert('Export failed: ' + err.message);
    }
  }, []);

  const handleExportPDF = useCallback(async () => {
    try {
      // Send the full chat history (including chart data) to the backend
      const chatHistory = messages
        .filter(m => !m.loading)
        .map(m => ({
          role: m.role,
          content: m.content || '',
          chart_data: m.chart_data || null,
          chart_type: m.chart_type || null,
          chart_keys: m.chart_keys || null,
        }));
      const lastQuery = messages.filter(m => m.role === 'user').pop()?.content || '';
      const lastResponse = messages.filter(m => m.role === 'assistant' && !m.loading).pop()?.content || '';
      await exportPDF(lastQuery, lastResponse, chatHistory);
    } catch (err) {
      alert('PDF export failed: ' + err.message);
    }
  }, [messages]);

  // ── Key handler ──
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const hasData = !!schema;
  const columnNames = new Set(Object.keys(schema?.columns || {}).map(name => name.trim()));
  const complaintChat = ['region','complaint_id','first_response_hours','is_sla_breached']
    .every(field => columnNames.has(field));
  const retailChat = ['month','channel','revenue_usd'].every(field => Object.hasOwn(schema?.columns || {}, field));
  const suggestedTurns = complaintChat ? complaintQuestions : retailChat ? retailQuestions : [];
  const lastQuestion = messages.findLast(msg => msg.role === 'user')?.content;
  const hasRag = ragFiles && (ragFiles.has_text_index || ragFiles.has_audio_index || ragFiles.has_image_index);
  const chatIsEmpty = messages.length === 0;

  return (
    <div className="flex h-screen overflow-hidden bg-base">
      {/* ── Sidebar ── */}
      {sidebarOpen && <button aria-label="Close data sources" className="fixed inset-0 z-20 bg-black/60 md:hidden" onClick={() => setSidebarOpen(false)} />}
      <div className={`${sidebarOpen ? 'fixed inset-y-0 left-0 z-30' : 'hidden'} md:static md:block`}>
        <Sidebar
          activeTab={activeTab}
          navigate={setActiveTab}
          sourcePicker={sourcePicker}
          maskSensitive={maskSensitive}
          onMaskChange={async enabled => {
            try { setMaskSensitive((await togglePrivacy(enabled)).mask_sensitive); }
            catch (err) { alert(err.message); }
          }}
          schema={schema}
          onUpload={handleUpload}
          onRagUpload={handleRagUpload}
          onMedicalUpload={openMedicalFiles}
          isUploading={isUploading}
          uploadResult={uploadResult}
          ragResults={ragResults}
          ragFiles={ragFiles}
          onQuickAction={handleQuickAction}
          isProcessing={isProcessing}
          routingMode={routingMode}
          setRoutingMode={setRoutingMode}
          onClearChat={handleClear}
          onClearRag={handleClearRag}
          onExportCSV={handleExportCSV}
          onExportPDF={handleExportPDF}
        />
      </div>

      {/* ── Main Content ── */}
      <main className="flex-1 flex flex-col relative overflow-hidden bg-surfaceLow">

        {/* Header Bar with Tabs */}
        <header className="workspace-bar">
          <div className="breadcrumb"><button className="md:hidden" aria-label="Open data sources" onClick={() => setSidebarOpen(true)}><PanelLeft size={19}/></button>
            <span>Workspace</span><ChevronRight size={14}/><strong>{TAB_NAMES[activeTab]}</strong></div>
          <div className="bar-actions"><AppearanceSwitch/>
            <div className="connection"><i data-status={backendStatus}/>{backendStatus === 'online' ? 'Connected' : backendStatus === 'offline' ? 'Offline' : 'Connecting…'}</div>
          </div>
        </header>

        {/* ── Explorer View ── */}
        {activeTab === 'explorer' && (
          <div className="explorer-workspace">
            {hasData && <div className="explorer-mode" role="group" aria-label="Data Explorer view">
              <button aria-pressed={explorerView === 'dataset'} onClick={() => setExplorerView('dataset')}>Current dataset</button>
              <button aria-pressed={explorerView === 'demos'} onClick={() => setExplorerView('demos')}>Demos</button>
            </div>}
            <div key={hasData ? explorerView : 'demos'} className="explorer-content">
              {uploadError && <p className="demo-alert" role="alert">{uploadError}</p>}
              {hasData && explorerView === 'dataset'
                ? <div className="px-4 py-6 sm:px-7"><DataExplorer schema={schema} uploadResult={uploadResult}/></div>
                : <ExplorerDemos onUpload={handleUpload} chooseFile={() => sourcePicker.current?.click()}
                    busy={busy} hasData={hasData}/>}
            </div>
          </div>
        )}

        {/* ── Chat View ── */}
        {activeTab === 'medical' && (
          <div className="flex-1 overflow-y-auto">
            <MedicalImaging workspace={imaging} onOpen={openMedicalFiles} />
          </div>
        )}
        {activeTab === 'chat' && (
          <>
            <div
              ref={chatContainerRef}
              onScroll={handleScroll}
              className="flex-1 overflow-y-auto px-4 py-6 sm:px-7"
            >
              {chatIsEmpty ? (
                <ChatStart hasData={hasData} hasRag={hasRag} openExplorer={() => setActiveTab('explorer')}
                  chooseFile={() => sourcePicker.current?.click()} openImaging={() => setActiveTab('medical')}
                  ask={handleSend} busy={busy}/>
              ) : (
                /* ── Messages ── */
                <div className="max-w-4xl mx-auto space-y-6">
                  {messages.map((msg, i) => (
                    <ChatMessage
                      key={i}
                      message={msg}
                      isLast={i === messages.length - 1}
                    />
                  ))}
                  <div ref={chatEndRef} />
                </div>
              )}
              {suggestedTurns.length > 0 && <section className="dataset-chat-demo">
                <h2>{chatIsEmpty ? 'Ask about this dataset' : 'Ask a follow-up'}</h2>
                <div className="prompt-list">{suggestedTurns.filter(q => q.prompt !== lastQuestion).map(q =>
                  <button key={q.field} disabled={busy} onClick={() => handleSend(q.prompt, 'Structured (CSV)')}>
                    {q.prompt}<ChevronRight size={16}/></button>)}</div>
              </section>}
              <details className="dataset-chat-demo" open={!hasData || undefined} key={hasData ? 'loaded' : 'empty'}>
                <summary>Try a dataset conversation</summary>
                <p>{hasData ? 'Choosing a demo switches the active spreadsheet and keeps earlier messages.' : 'Choose a sample to open it and send the first question.'}</p>
                <div className="flex flex-wrap gap-2">
                  <button className="quick-action-btn" disabled={busy} onClick={() => startDemoChat('complaints')}>Customer support shift briefing</button>
                  <button className="quick-action-btn" disabled={busy} onClick={() => startDemoChat('retail')}>Retail sales review</button>
                </div>
                {uploadError && <p role="alert">{uploadError}</p>}
              </details>
            </div>

            {/* Scroll to Bottom Button */}
            {showScrollBtn && (
              <button
                onClick={scrollToBottom}
                aria-label="Scroll to latest message"
                className="quick-action-btn absolute bottom-24 right-8 z-20"
              >
                <ArrowDown size={14} />
              </button>
            )}

            {/* ── Floating Input ── */}
            <div className="composer-panel">
              <div className="max-w-4xl mx-auto pointer-events-auto">
                <div className="input-bar p-1.5 flex items-end gap-2">
                  <div className="pl-3 pb-2.5 flex items-center gap-1">
                    <MessageSquare size={14} className="text-textDim/30" />
                  </div>
                  <textarea aria-label="Data question"
                    ref={inputRef}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={
                      hasData
                        ? "Ask anything about your data…"
                        : hasRag
                        ? "Ask about your documents…"
                        : "Upload data to get started…"
                    }
                    disabled={backendStatus === 'offline'}
                    rows={1}
                    className="
                      flex-1 bg-transparent border-0 outline-none resize-none
                      text-textMain placeholder:text-textDim
                      text-[13px] leading-relaxed py-2.5
                      max-h-32 min-h-[36px]
                      disabled:opacity-50
                    "
                    style={{ fieldSizing: 'content' }}
                  />
                  <div className="flex items-center gap-1.5 pb-1">
                    <button
                      aria-label="Send question"
                      onClick={() => handleSend()}
                      disabled={!query.trim() || isProcessing || backendStatus === 'offline'}
                      className={`
                        p-2.5 rounded-xl transition-all duration-200 shrink-0
                        ${query.trim() && !isProcessing
                          ? 'bg-primary text-onPrimary hover:bg-primaryContainer'
                          : 'bg-surfaceHigh/50 text-textDim/30 cursor-not-allowed'
                        }
                      `}
                    >
                      {isProcessing ? (
                        <div className="w-[14px] h-[14px] border-2 border-white/20 border-t-white rounded-full" style={{ animation: 'spin 0.7s linear infinite' }} />
                      ) : (
                        <Send size={14} strokeWidth={2.5} />
                      )}
                    </button>
                  </div>
                </div>

              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
