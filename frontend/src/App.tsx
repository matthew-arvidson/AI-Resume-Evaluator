import { useState } from 'react';
import ResumeUploader from './components/ResumeUploader';
import CandidatesList from './components/CandidatesList';
import './App.css';

type View = 'evaluate' | 'candidates';

export default function App() {
  const [view, setView] = useState<View>('evaluate');

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-top">
          <div>
            <h1>BIP <span className="accent">ATS</span></h1>
            <p>AI-powered resume evaluation</p>
          </div>
          <nav className="app-nav" role="tablist">
            <button
              role="tab"
              aria-selected={view === 'evaluate'}
              className={`app-nav-tab ${view === 'evaluate' ? 'active' : ''}`}
              onClick={() => setView('evaluate')}
            >
              Evaluate
            </button>
            <button
              role="tab"
              aria-selected={view === 'candidates'}
              className={`app-nav-tab ${view === 'candidates' ? 'active' : ''}`}
              onClick={() => setView('candidates')}
            >
              Candidates
            </button>
          </nav>
        </div>
      </header>
      <main className="app-main">
        {view === 'evaluate' ? <ResumeUploader /> : <CandidatesList />}
      </main>
    </div>
  );
}
