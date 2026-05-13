import ResumeUploader from './components/ResumeUploader';
import './App.css';

export default function App() {
  return (
    <div className="app">
      <header className="app-header">
        <h1>BIP <span className="accent">ATS</span></h1>
        <p>AI-powered resume evaluation</p>
      </header>
      <main className="app-main">
        <ResumeUploader />
      </main>
    </div>
  );
}
