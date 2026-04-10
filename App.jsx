import { useState, useRef } from "react";
import "./App.css";

const API_BASE = import.meta.env.VITE_API_URL || "http://localhost:5000";

const SAMPLE_TEXTS = [
  "Scientists have confirmed that drinking lemon water every morning completely cures diabetes and reverses aging. Big Pharma DOESN'T want you to know this secret!",
  "The Federal Reserve announced a 0.25% interest rate cut today, citing easing inflation metrics and stronger-than-expected employment data from the Bureau of Labor Statistics.",
  "BREAKING: Anonymous sources reveal the government has been hiding alien technology since 1947. They CANNOT silence us anymore!! Share before this gets taken down!",
];

export default function App() {
  const [text, setText] = useState("");
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [charCount, setCharCount] = useState(0);
  const textareaRef = useRef(null);

  const handleTextChange = (e) => {
    setText(e.target.value);
    setCharCount(e.target.value.length);
    setError(null);
  };

  const handleAnalyze = async () => {
    if (!text.trim()) return;
    setLoading(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch(`${API_BASE}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: text.trim() }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Analysis failed");
      setResult(data);
    } catch (err) {
      setError(err.message || "Could not reach the Ministry of Truth API.");
    } finally {
      setLoading(false);
    }
  };

  const handleSample = (sample) => {
    setText(sample);
    setCharCount(sample.length);
    setResult(null);
    setError(null);
    textareaRef.current?.focus();
  };

  const handleClear = () => {
    setText("");
    setCharCount(0);
    setResult(null);
    setError(null);
  };

  return (
    <div className="page">
      <header className="masthead">
        <div className="masthead-top">
          <span className="masthead-date">{new Date().toLocaleDateString("en-IN", { weekday: "long", year: "numeric", month: "long", day: "numeric" }).toUpperCase()}</span>
          <span className="masthead-slogan">TRUTH IS WHAT THE STATE DECIDES</span>
          <span className="masthead-edition">VOL. MMXXVI · NO. 1</span>
        </div>
        <div className="masthead-divider" />
        <h1 className="masthead-title">THE SIDDHANT TIMES</h1>
        <div className="masthead-subtitle-bar">
          <span>MINISTRY OF INFORMATION VERIFICATION</span>
          <span className="dot">◆</span>
          <span>ESTABLISHED BY SUPREME DECREE</span>
          <span className="dot">◆</span>
          <span>DISSENT WILL BE NOTED</span>
        </div>
        <div className="masthead-divider thick" />
        <p className="masthead-lead">
          Submit your text for mandatory truth classification by our
          <strong> RoBERTa Neural Apparatus</strong>, fine-tuned on the LIAR dataset with 89.2% F1-Score.
          All results are final. There is no appeal process.
        </p>
      </header>

      <main className="content">
        <div className="columns">

          <section className="col col-main">
            <div className="section-header">
              <h2>SUBMIT FOR EXAMINATION</h2>
            </div>

            <div className="sample-bar">
              <span className="sample-label">APPROVED SAMPLES:</span>
              {SAMPLE_TEXTS.map((s, i) => (
                <button key={i} className="sample-btn" onClick={() => handleSample(s)}>
                  SPECIMEN {i + 1}
                </button>
              ))}
            </div>

            <div className="input-block">
              <textarea
                ref={textareaRef}
                className="text-input"
                value={text}
                onChange={handleTextChange}
                placeholder="PASTE ARTICLE OR HEADLINE FOR STATE EVALUATION..."
                maxLength={5000}
                rows={8}
              />
              <div className="input-footer">
                <span className={`char-count ${charCount > 4500 ? "danger" : ""}`}>
                  {charCount} / 5000 CHARACTERS
                </span>
                <div className="btn-row">
                  <button className="btn-secondary" onClick={handleClear}>CLEAR</button>
                  <button
                    className={`btn-primary ${loading ? "loading" : ""}`}
                    onClick={handleAnalyze}
                    disabled={!text.trim() || loading}
                  >
                    {loading ? (
                      <><span className="spinner" /> PROCESSING...</>
                    ) : (
                      "▶ SUBMIT TO TRIBUNAL"
                    )}
                  </button>
                </div>
              </div>
            </div>

            {error && (
              <div className="error-block">
                <span className="error-icon">⚠</span>
                <span>{error}</span>
              </div>
            )}

            {result && <VerdictPanel result={result} inputText={text} />}
          </section>

          <aside className="col col-side">
            <div className="section-header">
              <h2>MINISTRY BULLETIN</h2>
            </div>
            <div className="bulletin-item">
              <h3>ON THE MATTER OF TRUTH</h3>
              <p>Citizens are reminded that unauthorized distribution of unverified information is a Class II offense under Decree 1984-B. Submit all suspicious material for review immediately.</p>
            </div>
            <div className="divider-thin" />
            <div className="bulletin-item">
              <h3>TECHNICAL APPARATUS</h3>
              <p>The State employs <strong>RoBERTa</strong>, a Robustly Optimized BERT Pretraining Approach, fine-tuned on the LIAR dataset comprising 12,836 verified statements.</p>
            </div>
            <div className="divider-thin" />
            <div className="bulletin-item">
              <h3>PERFORMANCE RECORD</h3>
              <div className="stat-grid">
                <div className="stat">
                  <span className="stat-val">89.2%</span>
                  <span className="stat-lbl">F1 SCORE</span>
                </div>
                <div className="stat">
                  <span className="stat-val">12.8K</span>
                  <span className="stat-lbl">TRAINING SAMPLES</span>
                </div>
                <div className="stat">
                  <span className="stat-val">512</span>
                  <span className="stat-lbl">MAX TOKENS</span>
                </div>
                <div className="stat">
                  <span className="stat-val">6</span>
                  <span className="stat-lbl">LIAR LABELS</span>
                </div>
              </div>
            </div>
            <div className="divider-thin" />
            <div className="bulletin-item">
              <h3>DISSEMINATION CHANNELS</h3>
              <p>All findings may be forwarded to approved re-education facilities. The Ministry accepts no liability for psychological distress caused by encountering falsehoods.</p>
            </div>
            <div className="divider-thin" />
            <div className="bulletin-item propagandist-box">
              <p className="quote-text">"The people will believe what we tell them they believe."</p>
              <p className="quote-attr">— The Ministry of Truth</p>
            </div>
          </aside>
        </div>
      </main>

      <footer className="page-footer">
        <div className="footer-inner">
          <span>© THE SIDDHANT TIMES · ALL RIGHTS RESERVED BY THE STATE</span>
          <span className="dot">◆</span>
          <span>STACK: REACT · FLASK · HUGGINGFACE TRANSFORMERS · ROBERTA</span>
          <span className="dot">◆</span>
          <span>RESISTANCE IS FUTILE</span>
        </div>
      </footer>
    </div>
  );
}

function VerdictPanel({ result, inputText }) {
  const isFake = result.verdict === "FAKE";

  const highlightedText = () => {
    if (!result.suspicious_sentences?.length) return inputText;
    let out = inputText;
    result.suspicious_sentences.forEach(({ sentence, suspicion_score }) => {
      const escaped = sentence.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const cls = suspicion_score > 0.66 ? "highlight-high" : suspicion_score > 0.33 ? "highlight-mid" : "highlight-low";
      out = out.replace(new RegExp(escaped, "g"), `<mark class="${cls}">${sentence}</mark>`);
    });
    return out;
  };

  return (
    <div className={`verdict-panel ${isFake ? "verdict-fake" : "verdict-real"}`}>
      <div className="verdict-header">
        <div className="verdict-stamp">
          <span className="stamp-text">{isFake ? "FABRICATION" : "VERIFIED"}</span>
        </div>
        <div className="verdict-meta">
          <div className="verdict-title">{isFake ? "⚠ DISINFORMATION DETECTED" : "✓ AUTHENTIC INFORMATION"}</div>
          <div className="verdict-conf">CONFIDENCE: {result.confidence}%</div>
        </div>
      </div>

      <div className="prob-bars">
        <div className="prob-row">
          <span className="prob-lbl">REAL</span>
          <div className="bar-track">
            <div className="bar real" style={{ width: `${result.real_probability}%` }} />
          </div>
          <span className="prob-val">{result.real_probability}%</span>
        </div>
        <div className="prob-row">
          <span className="prob-lbl">FAKE</span>
          <div className="bar-track">
            <div className="bar fake" style={{ width: `${result.fake_probability}%` }} />
          </div>
          <span className="prob-val">{result.fake_probability}%</span>
        </div>
      </div>

      {result.suspicious_sentences?.length > 0 && (
        <div className="suspicious-section">
          <h3 className="suspicious-title">▼ SUSPICIOUS PASSAGES FLAGGED FOR REVIEW</h3>
          <div
            className="highlighted-text"
            dangerouslySetInnerHTML={{ __html: highlightedText() }}
          />
          <div className="legend">
            <span className="legend-item"><mark className="highlight-high">■</mark> HIGH SUSPICION</span>
            <span className="legend-item"><mark className="highlight-mid">■</mark> MODERATE</span>
            <span className="legend-item"><mark className="highlight-low">■</mark> LOW</span>
          </div>
        </div>
      )}

      <div className="verdict-stats">
        <span>{result.word_count} WORDS</span>
        <span>{result.sentence_count} SENTENCES</span>
        <span>{result.suspicious_sentences?.length || 0} FLAGGED</span>
        <span>MODEL: {result.model}</span>
      </div>
    </div>
  );
}
