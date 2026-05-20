import { useCallback, useEffect, useRef, useState } from 'react';
import type { DragEvent, ChangeEvent } from 'react';
import RankedResults from './RankedResults';
import type { JobMatch, JobPosting } from '../types/evaluation';
import './ResumeUploader.css';

type UploadState = 'idle' | 'dragging' | 'uploading' | 'success' | 'error';
type ResumeMode = 'upload' | 'text';

export default function ResumeUploader() {
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [resumeMode, setResumeMode] = useState<ResumeMode>('upload');
  const [candidateName, setCandidateName] = useState<string>('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [resumeText, setResumeText] = useState<string>('');
  const [jobPostings, setJobPostings] = useState<JobPosting[]>([]);
  const [selectedJobIds, setSelectedJobIds] = useState<Set<number>>(new Set());
  const [rankedResults, setRankedResults] = useState<JobMatch[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    fetch('/api/GetJobPostings')
      .then((r) => r.json())
      .then((data: JobPosting[]) => {
        setJobPostings(data);
        setSelectedJobIds(new Set(data.map((p) => p.id)));
      })
      .catch(() => {
        // non-fatal
      });
  }, []);

  const toggleJobId = useCallback((id: number) => {
    setSelectedJobIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }, []);

  const allSelected = jobPostings.length > 0 && selectedJobIds.size === jobPostings.length;
  const toggleSelectAll = useCallback(() => {
    setSelectedJobIds(allSelected ? new Set() : new Set(jobPostings.map((p) => p.id)));
  }, [allSelected, jobPostings]);

  const handleFile = useCallback((file: File) => {
    if (file.type !== 'application/pdf') {
      setErrorMessage('Only PDF files are accepted.');
      setUploadState('error');
      return;
    }
    setSelectedFile(file);
    setRankedResults(null);
    setErrorMessage('');
    setUploadState('idle');
  }, []);

  const onDragOver = useCallback((e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setUploadState('dragging');
  }, []);

  const onDragLeave = useCallback(() => {
    setUploadState('idle');
  }, []);

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const onInputChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) handleFile(file);
    },
    [handleFile]
  );

  const handleSubmit = useCallback(async () => {
    if (!candidateName.trim()) {
      setErrorMessage("Please enter the candidate's name before evaluating.");
      setUploadState('error');
      return;
    }

    if (resumeMode === 'upload' && !selectedFile) return;
    if (resumeMode === 'text' && !resumeText.trim()) {
      setErrorMessage('Please enter resume text before evaluating.');
      setUploadState('error');
      return;
    }

    if (selectedJobIds.size === 0) {
      setErrorMessage('Please select at least one position to evaluate against.');
      setUploadState('error');
      return;
    }

    setUploadState('uploading');
    setRankedResults(null);
    setErrorMessage('');

    const formData = new FormData();
    formData.append('candidate_name', candidateName.trim());
    formData.append('job_ids', Array.from(selectedJobIds).join(','));
    if (resumeMode === 'upload' && selectedFile) {
      formData.append('resume', selectedFile);
    } else {
      formData.append('resume_text', resumeText.trim());
    }

    try {
      const response = await fetch('/api/EvaluateAgainstAll', {
        method: 'POST',
        body: formData,
      });
      if (!response.ok) throw new Error(`Server error: ${response.status}`);
      const data: JobMatch[] = await response.json();
      setRankedResults(data);
      setUploadState('success');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unknown error');
      setUploadState('error');
    }
  }, [resumeMode, selectedFile, resumeText, candidateName, selectedJobIds]);

  const reset = useCallback(() => {
    setUploadState('idle');
    setCandidateName('');
    setSelectedFile(null);
    setResumeText('');
    setRankedResults(null);
    setErrorMessage('');
    setSelectedJobIds(new Set(jobPostings.map((p) => p.id)));
    if (inputRef.current) inputRef.current.value = '';
  }, [jobPostings]);

  const hasResume = resumeMode === 'upload' ? !!selectedFile : !!resumeText.trim();

  const isSubmitDisabled =
    !candidateName.trim() ||
    !hasResume ||
    selectedJobIds.size === 0;

  return (
    <div className="uploader-container">
      <div className="resume-section">
        <div className="candidate-name-field">
          <label className="jd-label" htmlFor="candidate-name">
            Candidate Name <span className="jd-required">*</span>
          </label>
          <input
            id="candidate-name"
            type="text"
            className="candidate-name-input"
            placeholder="e.g. Jane Smith"
            value={candidateName}
            onChange={(e) => setCandidateName(e.target.value)}
            autoComplete="off"
          />
        </div>

        <label className="jd-label">
          Resume <span className="jd-required">*</span>
        </label>

        <div className="jd-mode-toggle" role="radiogroup" aria-label="Resume input mode">
          <label className={`jd-radio-option ${resumeMode === 'upload' ? 'active' : ''}`}>
            <input
              type="radio"
              name="resume-mode"
              value="upload"
              checked={resumeMode === 'upload'}
              onChange={() => setResumeMode('upload')}
            />
            <span>Upload PDF</span>
          </label>
          <label className={`jd-radio-option ${resumeMode === 'text' ? 'active' : ''}`}>
            <input
              type="radio"
              name="resume-mode"
              value="text"
              checked={resumeMode === 'text'}
              onChange={() => setResumeMode('text')}
            />
            <span>Enter Text</span>
          </label>
        </div>

        {resumeMode === 'upload' && (
          <div
            className={`drop-zone ${uploadState === 'dragging' ? 'dragging' : ''}`}
            onDragOver={onDragOver}
            onDragLeave={onDragLeave}
            onDrop={onDrop}
            onClick={() => inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => e.key === 'Enter' && inputRef.current?.click()}
            aria-label="Upload resume PDF"
          >
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf"
              onChange={onInputChange}
              className="hidden-input"
              aria-hidden="true"
            />
            <div className="drop-zone-icon">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 16v-8m0 0-3 3m3-3 3 3M20.25 14.5A8.25 8.25 0 1 1 5.84 8.77" />
              </svg>
            </div>
            {selectedFile ? (
              <p className="drop-zone-text selected">{selectedFile.name}</p>
            ) : (
              <>
                <p className="drop-zone-text">Drag & drop a PDF resume here</p>
                <p className="drop-zone-subtext">or click to browse</p>
              </>
            )}
          </div>
        )}

        {resumeMode === 'text' && (
          <>
            <textarea
              className="jd-textarea"
              placeholder="Paste or type your resume text here…"
              value={resumeText}
              onChange={(e) => setResumeText(e.target.value)}
              rows={10}
            />
            {resumeText.trim().length > 0 && (
              <p className="jd-char-count">{resumeText.trim().length} characters</p>
            )}
          </>
        )}
      </div>

      <div className="jd-section">
        <label className="jd-label">
          Open Positions <span className="jd-required">*</span>
        </label>

        {jobPostings.length > 0 && (
          <div className="jd-postings-list">
            <div className="jd-postings-controls">
              <span className="jd-postings-count">
                {selectedJobIds.size} of {jobPostings.length} selected
              </span>
              <button className="jd-select-all-btn" type="button" onClick={toggleSelectAll}>
                {allSelected ? 'Deselect all' : 'Select all'}
              </button>
            </div>
            {jobPostings.map((p) => (
              <label key={p.id} className={`jd-posting-checkbox ${selectedJobIds.has(p.id) ? 'checked' : ''}`}>
                <input
                  type="checkbox"
                  checked={selectedJobIds.has(p.id)}
                  onChange={() => toggleJobId(p.id)}
                />
                <span>{p.title}</span>
              </label>
            ))}
          </div>
        )}
      </div>

      {uploadState === 'error' && (
        <p className="status-error">{errorMessage}</p>
      )}

      <div className="uploader-actions">
        {hasResume && uploadState !== 'uploading' && (
          <button
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={isSubmitDisabled}
          >
            {uploadState === 'success'
              ? 'Re-evaluate'
              : allSelected
              ? 'Match All Positions'
              : `Match ${selectedJobIds.size} Position${selectedJobIds.size !== 1 ? 's' : ''}`}
          </button>
        )}
        {uploadState === 'uploading' && (
          <button className="btn btn-primary" disabled>
            <span className="spinner" /> Evaluating…
          </button>
        )}
        {(candidateName.trim() || selectedFile || resumeText.trim() || rankedResults) && (
          <button className="btn btn-ghost" onClick={reset}>
            Clear
          </button>
        )}
      </div>

      {rankedResults && <RankedResults matches={rankedResults} />}
    </div>
  );
}
