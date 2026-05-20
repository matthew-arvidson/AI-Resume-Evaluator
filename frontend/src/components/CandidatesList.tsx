import { useCallback, useEffect, useState } from 'react';
import type { StoredEvaluation } from '../types/evaluation';
import './CandidatesList.css';

type StatusFilter = 'all' | 'proceed' | 'reject';

interface CandidateGroup {
  name: string;
  evaluations: StoredEvaluation[];
}

function groupByCandidate(evaluations: StoredEvaluation[]): CandidateGroup[] {
  const map = new Map<string, StoredEvaluation[]>();
  for (const ev of evaluations) {
    const key = ev.candidate_name;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(ev);
  }
  return Array.from(map.entries())
    .map(([name, evals]) => ({ name, evaluations: evals }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export default function CandidatesList() {
  const [evaluations, setEvaluations] = useState<StoredEvaluation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [jobTitleFilter, setJobTitleFilter] = useState('');
  const [expandedNames, setExpandedNames] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<StoredEvaluation | null>(null);

  const fetchEvaluations = useCallback(async (status: StatusFilter, jobTitle: string) => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (status !== 'all') params.set('status', status);
      if (jobTitle.trim()) params.set('job_title', jobTitle.trim());
      const qs = params.toString();
      const response = await fetch(`/api/GetEvaluations${qs ? `?${qs}` : ''}`);
      if (!response.ok) throw new Error(`Server error: ${response.status}`);
      const data: StoredEvaluation[] = await response.json();
      setEvaluations(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load evaluations.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchEvaluations(statusFilter, jobTitleFilter);
  }, [fetchEvaluations, statusFilter, jobTitleFilter]);

  const toggleExpanded = useCallback((name: string) => {
    setExpandedNames((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name); else next.add(name);
      return next;
    });
  }, []);

  const allJobTitles = [...new Set(evaluations.map((e) => e.job_title))].sort();
  const groups = groupByCandidate(evaluations);
  const totalCandidates = groups.length;

  return (
    <div className="candidates-container">
      <div className="candidates-header">
        <div>
          <h2 className="candidates-title">Evaluated Candidates</h2>
          <p className="candidates-subtitle">
            {loading
              ? 'Loading…'
              : `${totalCandidates} candidate${totalCandidates !== 1 ? 's' : ''} · ${evaluations.length} evaluation${evaluations.length !== 1 ? 's' : ''}`}
          </p>
        </div>
        <button
          className="candidates-refresh"
          onClick={() => fetchEvaluations(statusFilter, jobTitleFilter)}
          title="Refresh"
          aria-label="Refresh"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </button>
      </div>

      <div className="candidates-filters">
        <div className="filter-group" role="radiogroup" aria-label="Status filter">
          {(['all', 'proceed', 'reject'] as StatusFilter[]).map((s) => (
            <label key={s} className={`filter-chip ${statusFilter === s ? 'active' : ''} ${s}`}>
              <input
                type="radio"
                name="status-filter"
                value={s}
                checked={statusFilter === s}
                onChange={() => setStatusFilter(s)}
              />
              {s === 'all' ? 'All' : s.charAt(0).toUpperCase() + s.slice(1)}
            </label>
          ))}
        </div>

        <select
          className="filter-select"
          value={jobTitleFilter}
          onChange={(e) => setJobTitleFilter(e.target.value)}
          aria-label="Filter by job title"
        >
          <option value="">All positions</option>
          {allJobTitles.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
      </div>

      {error && <p className="candidates-error">{error}</p>}

      {!loading && !error && evaluations.length === 0 && (
        <div className="candidates-empty">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 002.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 00-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 00.75-.75 2.25 2.25 0 00-.1-.664m-5.8 0A2.251 2.251 0 0113.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25z" />
          </svg>
          <p>No evaluations found.</p>
          <p className="candidates-empty-sub">Evaluate some resumes first, then check back here.</p>
        </div>
      )}

      {!loading && groups.length > 0 && (
        <div className="accordion-list">
          {groups.map((group) => {
            const proceedCount = group.evaluations.filter((e) => e.status === 'proceed').length;
            const isOpen = expandedNames.has(group.name);

            return (
              <div key={group.name} className={`accordion-group ${isOpen ? 'open' : ''}`}>
                <button
                  className="accordion-header"
                  onClick={() => toggleExpanded(group.name)}
                  aria-expanded={isOpen}
                >
                  <div className="accordion-header-left">
                    <div className="accordion-candidate-name">{group.name}</div>
                    <div className="accordion-summary">
                      {group.evaluations.length} evaluation{group.evaluations.length !== 1 ? 's' : ''}
                      {proceedCount > 0 && (
                        <span className="accordion-proceed-pill">{proceedCount} proceed</span>
                      )}
                    </div>
                  </div>
                  <svg
                    className="accordion-chevron"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                  >
                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
                  </svg>
                </button>

                {isOpen && (
                  <div className="accordion-body">
                    {group.evaluations.map((ev, i) => (
                      <button
                        key={i}
                        className="accordion-job-row"
                        onClick={() => setSelected(ev)}
                      >
                        <span className="accordion-job-title">{ev.job_title}</span>
                        <div className="accordion-job-right">
                          <span className={`accordion-job-score ${ev.status}`}>{ev.fit_score}</span>
                          <span className={`candidate-badge ${ev.status}`}>
                            {ev.status === 'proceed' ? 'Proceed' : 'Reject'}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {selected && (
        <div className="modal-overlay" onClick={() => setSelected(null)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3 className="modal-candidate-name">{selected.candidate_name}</h3>
                <p className="modal-job-title">{selected.job_title}</p>
              </div>
              <button className="modal-close" onClick={() => setSelected(null)} aria-label="Close">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>
            <div className="modal-score-row">
              <div className={`modal-score ${selected.status}`}>{selected.fit_score}<span>/100</span></div>
              <span className={`candidate-badge ${selected.status}`}>
                {selected.status === 'proceed' ? 'Proceed' : 'Reject'}
              </span>
            </div>
            <div className="modal-reasoning">
              <p className="modal-reasoning-label">AI Reasoning</p>
              <p className="modal-reasoning-text">{selected.reasoning}</p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
