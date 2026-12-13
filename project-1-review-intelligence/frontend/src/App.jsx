import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Activity, ArrowDownToLine, ArrowUpRight, BarChart3, Bell, BrainCircuit,
  Check, ChevronDown, ChevronLeft, ChevronRight, CircleHelp, Clock3, CloudUpload,
  FileSpreadsheet, Filter, LayoutDashboard, LoaderCircle, MessageSquareText,
  Plus, Search, Settings2, ShieldCheck, Sparkles, Star, ThumbsDown, ThumbsUp,
  Upload, X, Zap
} from "lucide-react";
import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis, BarChart, Bar
} from "recharts";

const API = "";
const COLORS = { Positive: "#16a779", Negative: "#e35d6a", Mixed: "#e7a23b", Neutral: "#8290a5" };
const moneyless = (n) => new Intl.NumberFormat("en-IN").format(n || 0);
const parseAttributes = (value) => {
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value || "[]"); } catch { return []; }
};
const shortDate = (value) => {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
};
const sentimentIcon = (name) => name === "Positive" ? <ThumbsUp size={13}/> : name === "Negative" ? <ThumbsDown size={13}/> : <Activity size={13}/>;

function App() {
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activePage, setActivePage] = useState("Overview");
  const [search, setSearch] = useState("");
  const [sentimentFilter, setSentimentFilter] = useState("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [showAnalyze, setShowAnalyze] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [analysis, setAnalysis] = useState(null);
  const [form, setForm] = useState({ business_name: "Demo Cafe", category: "restaurant", review_text: "", rating: 5 });
  const fileRef = useRef(null);

  async function loadReviews() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`${API}/api/reviews`);
      if (!response.ok) throw new Error(`Could not load reviews (${response.status})`);
      const data = await response.json();
      setReviews(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(`${err.message}. Make sure the FastAPI server is running on port 8000.`);
    } finally { setLoading(false); }
  }

  useEffect(() => { loadReviews(); }, []);

  const normalized = useMemo(() => reviews.map((r) => ({
    ...r,
    attributes: parseAttributes(r.attributes_json),
    overall_sentiment: r.overall_sentiment || "Neutral"
  })), [reviews]);

  const stats = useMemo(() => {
    const count = normalized.length;
    const sentimentCounts = ["Positive", "Negative", "Mixed", "Neutral"].reduce((acc, key) => {
      acc[key] = normalized.filter((r) => r.overall_sentiment === key).length;
      return acc;
    }, {});
    const positiveRate = count ? Math.round((sentimentCounts.Positive / count) * 100) : 0;
    const averageConfidence = count ? Math.round(normalized.reduce((sum, r) => sum + Number(r.confidence || 0), 0) / count * 100) : 0;
    return { count, sentimentCounts, positiveRate, averageConfidence };
  }, [normalized]);

  const sentimentData = ["Positive", "Negative", "Mixed", "Neutral"].map((name) => ({ name, value: stats.sentimentCounts[name] }));
  const attributeData = useMemo(() => {
    const counts = {};
    normalized.forEach((review) => review.attributes.forEach((attribute) => {
      const key = attribute.name || "Other";
      counts[key] ||= { name: key, Positive: 0, Negative: 0, Neutral: 0, Mixed: 0, total: 0 };
      counts[key][attribute.sentiment] = (counts[key][attribute.sentiment] || 0) + 1;
      counts[key].total += 1;
    }));
    return Object.values(counts).sort((a, b) => b.total - a.total).slice(0, 7);
  }, [normalized]);

  const trendData = useMemo(() => {
    const map = {};
    normalized.forEach((r) => {
      const date = r.created_at ? new Date(r.created_at) : null;
      if (!date || Number.isNaN(date.getTime())) return;
      const key = date.toLocaleDateString("en-IN", { day: "2-digit", month: "short" });
      map[key] ||= { date: key, Positive: 0, Negative: 0, Mixed: 0, Neutral: 0 };
      map[key][r.overall_sentiment] = (map[key][r.overall_sentiment] || 0) + 1;
    });
    return Object.values(map).slice(-7);
  }, [normalized]);

  const filtered = useMemo(() => normalized.filter((r) => {
    const q = search.toLowerCase();
    const matchesSearch = !q || [r.review_id, r.business_name, r.review_text, r.category].some((v) => String(v || "").toLowerCase().includes(q));
    const matchesSentiment = sentimentFilter === "All" || r.overall_sentiment === sentimentFilter;
    const matchesCategory = categoryFilter === "All" || r.category?.toLowerCase() === categoryFilter.toLowerCase();
    return matchesSearch && matchesSentiment && matchesCategory;
  }), [normalized, search, sentimentFilter, categoryFilter]);

  const recentReviews = [...normalized].slice(0, 6);
  const categories = [...new Set(normalized.map((r) => r.category).filter(Boolean))];

  async function submitAnalysis(event) {
    event.preventDefault();
    if (!form.review_text.trim()) return;
    setBusy(true); setNotice(""); setAnalysis(null);
    try {
      const response = await fetch(`${API}/api/analyze`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(form)
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Analysis failed");
      setAnalysis(data);
      setNotice("Review analysed and saved successfully.");
      await loadReviews();
    } catch (err) { setNotice(err.message); }
    finally { setBusy(false); }
  }

  async function uploadFile(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setBusy(true); setNotice("");
    const body = new FormData(); body.append("file", file);
    try {
      const response = await fetch(`${API}/api/upload`, { method: "POST", body });
      const data = await response.json();
      if (!response.ok) throw new Error(data.detail || "Upload failed");
      setNotice(`${data.processed} review${data.processed === 1 ? "" : "s"} analysed and saved.`);
      await loadReviews();
    } catch (err) { setNotice(err.message); }
    finally { setBusy(false); event.target.value = ""; }
  }

  const openAnalyze = () => { setAnalysis(null); setNotice(""); setShowAnalyze(true); };
  const openUpload = () => { setNotice(""); setShowUpload(true); };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark"><BrainCircuit size={22}/></div>
          <div><div className="brand-name">ReviewPilot</div><div className="brand-caption">INTELLIGENCE SUITE</div></div>
        </div>
        <div className="workspace-switch">
          <div className="workspace-avatar">DC</div>
          <div className="workspace-copy"><strong>Demo Company</strong><span>Workspace</span></div>
          <ChevronDown size={15} className="muted-icon"/>
        </div>
        <div className="nav-label">WORKSPACE</div>
        <nav className="nav-list">
          <NavItem icon={<LayoutDashboard size={18}/>} label="Overview" active={activePage === "Overview"} onClick={() => setActivePage("Overview")}/>
          <NavItem icon={<MessageSquareText size={18}/>} label="Reviews" active={activePage === "Reviews"} onClick={() => setActivePage("Reviews")} count={reviews.length}/>
          <NavItem icon={<BarChart3 size={18}/>} label="Attribute insights" active={activePage === "Attribute insights"} onClick={() => setActivePage("Attribute insights")}/>
        </nav>
        <div className="nav-label tools-label">TOOLS</div>
        <nav className="nav-list">
          <NavItem icon={<CloudUpload size={18}/>} label="Import reviews" onClick={openUpload}/>
          <NavItem icon={<FileSpreadsheet size={18}/>} label="Export report" onClick={() => { window.location.href = "/export"; }}/>
        </nav>
        <div className="sidebar-spacer"/>
        <div className="help-card">
          <div className="help-icon"><CircleHelp size={17}/></div>
          <strong>Need a hand?</strong>
          <p>Explore your review intelligence and discover what customers are saying.</p>
          <button onClick={() => setNotice("Tip: Upload a CSV or Excel file to analyse multiple reviews at once.")}>Quick tips <ArrowUpRight size={13}/></button>
        </div>
        <div className="profile-row"><div className="profile-avatar">AD</div><div className="profile-copy"><strong>Admin User</strong><span>Administrator</span></div><Settings2 size={17} className="muted-icon"/></div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumbs"><span>Workspace</span><ChevronRight size={14}/><strong>{activePage}</strong></div>
          <div className="topbar-actions">
            <div className="system-status"><span className="status-dot"/>{loading ? "Syncing" : "System operational"}</div>
            <button className="icon-button" aria-label="Notifications" onClick={() => setNotice("You're all caught up.")}><Bell size={18}/><i/></button>
            <div className="top-avatar">AD</div>
          </div>
        </header>

        <div className="page-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow"><Sparkles size={13}/> CUSTOMER EXPERIENCE ANALYTICS</div>
              <h1>{activePage === "Overview" ? "Review intelligence" : activePage}</h1>
              <p>{activePage === "Overview" ? "Understand customer sentiment. Find the signals behind every review." : activePage === "Reviews" ? "Explore, search and filter every analysed customer review." : "See which parts of the customer experience are winning or need attention."}</p>
            </div>
            <div className="heading-actions">
              <button className="button button-secondary" onClick={openUpload}><Upload size={16}/> Import reviews</button>
              <button className="button button-primary" onClick={openAnalyze}><Plus size={17}/> Analyse a review</button>
            </div>
          </div>

          {error && <div className="error-banner">{error}<button onClick={loadReviews}>Retry</button></div>}
          {notice && !showAnalyze && !showUpload && <div className="notice-banner"><Check size={16}/>{notice}<button onClick={() => setNotice("")}><X size={15}/></button></div>}

          {activePage === "Overview" && <>
            <div className="stats-grid">
              <StatCard label="Total reviews analysed" value={moneyless(stats.count)} helper="Across all business categories" icon={<MessageSquareText size={19}/>} tone="violet" />
              <StatCard label="Positive reviews" value={moneyless(stats.sentimentCounts.Positive)} helper={`${stats.positiveRate}% of all reviews`} icon={<ThumbsUp size={19}/>} tone="green" />
              <StatCard label="Negative reviews" value={moneyless(stats.sentimentCounts.Negative)} helper="Potential improvement areas" icon={<ThumbsDown size={19}/>} tone="rose" />
              <StatCard label="Avg. confidence score" value={`${stats.averageConfidence}%`} helper="Rule/model-reported confidence" icon={<ShieldCheck size={19}/>} tone="blue" />
            </div>

            <div className="insight-grid">
              <section className="panel sentiment-panel">
                <PanelHeading title="Sentiment distribution" subtitle="How customers feel about their experience" tag="ALL REVIEWS"/>
                <div className="sentiment-content">
                  <div className="donut-wrap">
                    <ResponsiveContainer width="100%" height={210}>
                      <PieChart><Pie data={sentimentData} dataKey="value" nameKey="name" innerRadius={66} outerRadius={91} paddingAngle={3} stroke="none">
                        {sentimentData.map((entry) => <Cell key={entry.name} fill={COLORS[entry.name]}/>)}
                      </Pie><Tooltip formatter={(value, name) => [value, name]}/></PieChart>
                    </ResponsiveContainer>
                    <div className="donut-center"><strong>{moneyless(stats.count)}</strong><span>Reviews</span></div>
                  </div>
                  <div className="legend-list">{sentimentData.map((item) => <div className="legend-item" key={item.name}><span className="legend-dot" style={{background: COLORS[item.name]}}/><span>{item.name}</span><strong>{item.value}</strong><small>{stats.count ? Math.round(item.value / stats.count * 100) : 0}%</small></div>)}</div>
                </div>
              </section>
              <section className="panel trend-panel">
                <PanelHeading title="Review activity" subtitle="Daily review volume from saved records" tag="RECENT"/>
                {trendData.length ? <ResponsiveContainer width="100%" height={230}>
                  <AreaChart data={trendData} margin={{top: 12, right: 8, left: -20, bottom: 0}}>
                    <defs><linearGradient id="positiveFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#18a77a" stopOpacity={0.18}/><stop offset="100%" stopColor="#18a77a" stopOpacity={0}/></linearGradient></defs>
                    <CartesianGrid strokeDasharray="3 4" vertical={false} stroke="#edf0f5"/>
                    <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{fill:"#8792a5",fontSize:11}}/>
                    <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{fill:"#8792a5",fontSize:11}}/>
                    <Tooltip/>
                    <Area type="monotone" dataKey="Positive" stroke="#16a779" strokeWidth={2.5} fill="url(#positiveFill)"/>
                    <Area type="monotone" dataKey="Negative" stroke="#e35d6a" strokeWidth={2} fill="transparent"/>
                  </AreaChart>
                </ResponsiveContainer> : <EmptyChart message="Review activity will appear here once you analyse reviews."/>}
              </section>
            </div>

            <div className="lower-grid">
              <section className="panel attribute-panel">
                <PanelHeading title="Attribute performance" subtitle="Sentiment by customer experience area" action="View insights" onAction={() => setActivePage("Attribute insights")}/>
                {attributeData.length ? <ResponsiveContainer width="100%" height={250}>
                  <BarChart data={attributeData} layout="vertical" margin={{top: 5, right: 12, left: 10, bottom: 0}} barCategoryGap={12}>
                    <CartesianGrid strokeDasharray="3 4" horizontal={false} stroke="#edf0f5"/>
                    <XAxis type="number" allowDecimals={false} axisLine={false} tickLine={false} tick={{fill:"#8792a5",fontSize:11}}/>
                    <YAxis type="category" dataKey="name" width={112} axisLine={false} tickLine={false} tick={{fill:"#566176",fontSize:11}}/>
                    <Tooltip/>
                    <Bar dataKey="Positive" stackId="a" fill="#16a779" radius={[4,0,0,4]}/>
                    <Bar dataKey="Negative" stackId="a" fill="#e35d6a"/>
                    <Bar dataKey="Mixed" stackId="a" fill="#e7a23b"/>
                    <Bar dataKey="Neutral" stackId="a" fill="#a9b4c4" radius={[0,4,4,0]}/>
                  </BarChart>
                </ResponsiveContainer> : <EmptyChart message="Attribute insights will appear after your first review analysis."/>}
              </section>
              <section className="panel category-panel">
                <PanelHeading title="Sentiment snapshot" subtitle="A quick look at the review mix"/>
                <div className="snapshot-list">
                  {sentimentData.map((item) => <div className="snapshot-row" key={item.name}><div className="snapshot-label"><span className="legend-dot" style={{background:COLORS[item.name]}}/>{item.name}</div><div className="snapshot-track"><span style={{width:`${stats.count ? item.value/stats.count*100 : 0}%`,background:COLORS[item.name]}}/></div><strong>{item.value}</strong></div>)}
                </div>
                <div className="snapshot-foot"><Zap size={15}/> {stats.sentimentCounts.Negative ? `${stats.sentimentCounts.Negative} negative reviews may need attention.` : "No negative reviews recorded yet."}</div>
              </section>
            </div>

            <section className="panel recent-panel">
              <PanelHeading title="Latest analysed reviews" subtitle="The most recently saved customer feedback" action="View all reviews" onAction={() => setActivePage("Reviews")}/>
              <ReviewTable rows={recentReviews} compact/>
            </section>
          </>}

          {activePage === "Reviews" && <section className="panel reviews-page-panel">
            <div className="filter-toolbar">
              <div className="search-box"><Search size={16}/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search reviews, business or ID..."/></div>
              <div className="filter-select"><Filter size={15}/><select value={sentimentFilter} onChange={(e) => setSentimentFilter(e.target.value)}><option>All</option><option>Positive</option><option>Negative</option><option>Mixed</option><option>Neutral</option></select></div>
              <div className="filter-select"><select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}><option>All</option>{categories.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
            </div>
            <div className="table-caption">{filtered.length} review{filtered.length === 1 ? "" : "s"} found</div>
            <ReviewTable rows={filtered}/>
          </section>}

          {activePage === "Attribute insights" && <section className="panel insights-page-panel">
            <PanelHeading title="Attribute-level intelligence" subtitle="Attribute sentiment is derived from the evidence found in each review." tag={`${attributeData.length} ATTRIBUTES`}/>
            {attributeData.length ? <div className="attribute-cards">{attributeData.map((item) => {
              const total = item.total || 1;
              const dominant = ["Positive","Negative","Mixed","Neutral"].sort((a,b) => item[b]-item[a])[0];
              return <div className="attribute-card" key={item.name}>
                <div className="attribute-card-top"><div className="attribute-icon"><Activity size={17}/></div><span className={`sentiment-pill ${dominant.toLowerCase()}`}>{dominant}</span></div>
                <h3>{item.name}</h3><p>{item.total} mention{item.total === 1 ? "" : "s"} across analysed reviews</p>
                <div className="stacked-track">{["Positive","Negative","Mixed","Neutral"].map((s) => <span key={s} style={{width:`${item[s]/total*100}%`,background:COLORS[s]}}/>)}</div>
                <div className="attribute-breakdown">{["Positive","Negative","Mixed","Neutral"].map((s) => <span key={s}><i style={{background:COLORS[s]}}/>{item[s]} {s.toLowerCase()}</span>)}</div>
              </div>;
            })}</div> : <EmptyChart message="No attribute data yet. Analyse a review or import a spreadsheet to get started."/>}
            <div className="evidence-note"><ShieldCheck size={17}/><div><strong>Evidence-led analysis</strong><p>Each attribute insight includes the text evidence that triggered its sentiment label. Review individual records below to inspect that evidence.</p></div></div>
            <ReviewTable rows={normalized.slice(0,8)} compact/>
          </section>}
          <footer className="page-footer"><span>ReviewPilot <b>·</b> Review Intelligence</span><span>Analysis mode: <strong>{loading ? "checking…" : "configured on backend"}</strong></span></footer>
        </div>
      </main>

      {showAnalyze && <Modal title="Analyse a customer review" subtitle="Run attribute-level sentiment analysis on a single review." onClose={() => setShowAnalyze(false)}>
        {analysis ? <div className="analysis-result">
          <div className="result-top"><div><span className="result-label">OVERALL SENTIMENT</span><h2>{analysis.overall_sentiment}</h2></div><span className={`sentiment-pill ${analysis.overall_sentiment?.toLowerCase()}`}>{analysis.confidence ? `${Math.round(analysis.confidence*100)}% confidence` : "Analysed"}</span></div>
          <p className="result-summary">{analysis.summary}</p>
          <h4>Attribute findings</h4>
          {analysis.attributes?.length ? analysis.attributes.map((a) => <div className="finding-row" key={a.name}><div><strong>{a.name}</strong><p>{a.evidence}</p></div><span className={`sentiment-pill ${a.sentiment?.toLowerCase()}`}>{a.sentiment}</span></div>) : <p className="muted-text">No matching attributes were found in this review.</p>}
          <button className="button button-primary full-button" onClick={() => { setShowAnalyze(false); setActivePage("Reviews"); }}>View saved reviews</button>
          <button className="text-button" onClick={() => { setAnalysis(null); setForm({...form, review_text:""}); }}>Analyse another review</button>
        </div> : <form className="modal-form" onSubmit={submitAnalysis}>
          <label>Business name<input value={form.business_name} onChange={(e) => setForm({...form,business_name:e.target.value})} required/></label>
          <div className="form-row"><label>Business category<select value={form.category} onChange={(e) => setForm({...form,category:e.target.value})}><option value="restaurant">Restaurant</option><option value="hotel">Hotel</option><option value="retail">Retail</option><option value="healthcare">Healthcare</option></select></label><label>Star rating<select value={form.rating} onChange={(e) => setForm({...form,rating:Number(e.target.value)})}><option value={5}>5 stars</option><option value={4}>4 stars</option><option value={3}>3 stars</option><option value={2}>2 stars</option><option value={1}>1 star</option></select></label></div>
          <label>Customer review<textarea rows={5} placeholder="Paste the customer's review here..." value={form.review_text} onChange={(e) => setForm({...form,review_text:e.target.value})} required/></label>
          {notice && <div className="inline-message">{notice}</div>}
          <button className="button button-primary full-button" disabled={busy || !form.review_text.trim()}>{busy ? <><LoaderCircle className="spin" size={16}/> Analysing…</> : <><Sparkles size={16}/> Analyse review</>}</button>
        </form>}
      </Modal>}

      {showUpload && <Modal title="Import customer reviews" subtitle="Upload a CSV or Excel file to analyse reviews in bulk." onClose={() => setShowUpload(false)}>
        <div className="upload-drop" onClick={() => fileRef.current?.click()} role="button" tabIndex={0} onKeyDown={(e) => e.key === "Enter" && fileRef.current?.click()}>
          <div className="upload-icon"><CloudUpload size={25}/></div><strong>Choose a file to upload</strong><span>CSV, XLS or XLSX files supported</span><button className="button button-secondary">Browse files</button>
          <input ref={fileRef} type="file" accept=".csv,.xls,.xlsx" hidden onChange={uploadFile}/>
        </div>
        <div className="upload-guidance"><strong>Required column</strong><code>Review Text</code><span>Optional columns: Review ID, Business Name, Category, Rating.</span></div>
        {busy && <div className="inline-message"><LoaderCircle className="spin" size={15}/> Processing your file…</div>}
        {notice && <div className="inline-message">{notice}</div>}
        <button className="button button-primary full-button" onClick={() => setShowUpload(false)}>Done</button>
      </Modal>}
    </div>
  );
}

function NavItem({icon,label,active,onClick,count}) {
  return <button className={`nav-item ${active ? "active" : ""}`} onClick={onClick}>{icon}<span>{label}</span>{count !== undefined && <small>{count}</small>}</button>;
}
function StatCard({label,value,helper,icon,tone}) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><div className={`stat-icon ${tone}`}>{icon}</div></div><div className="stat-value">{value}</div><div className="stat-helper">{helper}</div></div>;
}
function PanelHeading({title,subtitle,tag,action,onAction}) {
  return <div className="panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action ? <button className="link-button" onClick={onAction}>{action}<ArrowUpRight size={14}/></button> : tag ? <span className="panel-tag">{tag}</span> : null}</div>;
}
function EmptyChart({message}) { return <div className="empty-chart"><div className="empty-icon"><BarChart3 size={23}/></div><p>{message}</p></div>; }
function ReviewTable({rows,compact=false}) {
  const [expanded,setExpanded] = useState(null);
  if (!rows.length) return <div className="empty-table"><MessageSquareText size={22}/><strong>No reviews to show</strong><span>Analyse a review or import a file to populate this table.</span></div>;
  return <div className="table-wrap"><table className="review-table"><thead><tr><th>REVIEW / BUSINESS</th><th>CATEGORY</th><th>SENTIMENT</th><th>CONFIDENCE</th><th>DATE</th><th></th></tr></thead><tbody>
    {rows.map((r) => <React.Fragment key={r.id || r.review_id}><tr><td><div className="review-cell"><div className="business-initial">{(r.business_name || "B").slice(0,1).toUpperCase()}</div><div><strong>{r.business_name || "Unknown business"}</strong><span>{r.review_text}</span></div></div></td><td><span className="category-text">{r.category || "—"}</span></td><td><span className={`sentiment-pill ${String(r.overall_sentiment).toLowerCase()}`}>{sentimentIcon(r.overall_sentiment)}{r.overall_sentiment}</span></td><td><div className="confidence-cell"><span>{Math.round(Number(r.confidence || 0)*100)}%</span><div><i style={{width:`${Math.max(0,Math.min(100,Number(r.confidence||0)*100))}%`}}/></div></div></td><td className="date-cell">{shortDate(r.created_at)}</td><td><button className="row-expand" onClick={() => setExpanded(expanded === r.id ? null : r.id)} aria-label="Show details">{expanded === r.id ? <ChevronDown size={16}/> : <ChevronRight size={16}/>}</button></td></tr>
      {expanded === r.id && <tr className="expanded-row"><td colSpan="6"><div className="expanded-content"><p>{r.review_text}</p><div className="evidence-grid">{(r.attributes || parseAttributes(r.attributes_json)).map((a) => <div className="evidence-item" key={a.name}><strong>{a.name}</strong><span className={`sentiment-pill ${String(a.sentiment).toLowerCase()}`}>{a.sentiment}</span><p>{a.evidence}</p></div>)}</div></div></td></tr>}
    </React.Fragment>)}
  </tbody></table></div>;
}
function Modal({title,subtitle,onClose,children}) {
  return <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}><div className="modal-card"><div className="modal-heading"><div><h2>{title}</h2><p>{subtitle}</p></div><button className="icon-button" onClick={onClose}><X size={18}/></button></div>{children}</div></div>;
}

export default App;