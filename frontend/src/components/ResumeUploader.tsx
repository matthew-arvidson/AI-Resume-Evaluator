import { useCallback, useRef, useState } from 'react';
import type { DragEvent, ChangeEvent } from 'react';
import EvaluationResult from './EvaluationResult';
import type { CandidateEvaluation } from '../types/evaluation';
import './ResumeUploader.css';

type UploadState = 'idle' | 'dragging' | 'uploading' | 'success' | 'error';

export default function ResumeUploader() {
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [jobDescription, setJobDescription] = useState<string>('');
  const [result, setResult] = useState<CandidateEvaluation | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>('');
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFile = useCallback((file: File) => {
    if (file.type !== 'application/pdf') {
      setErrorMessage('Only PDF files are accepted.');
      setUploadState('error');
      return;
    }
    setSelectedFile(file);
    setResult(null);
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
    if (!selectedFile) return;
    if (!jobDescription.trim()) {
      setErrorMessage('Please paste a job description before evaluating.');
      setUploadState('error');
      return;
    }

    setUploadState('uploading');
    setResult(null);
    setErrorMessage('');

    const formData = new FormData();
    formData.append('resume', selectedFile);
    formData.append('job_description', jobDescription.trim());

    try {
      const response = await fetch('/api/EvaluateCandidate', {
        method: 'POST',
        body: formData,
      });

      if (!response.ok) {
        throw new Error(`Server error: ${response.status}`);
      }

      const data: CandidateEvaluation = await response.json();
      setResult(data);
      setUploadState('success');
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unknown error');
      setUploadState('error');
    }
  }, [selectedFile]);

  const reset = useCallback(() => {
    setUploadState('idle');
    setSelectedFile(null);
    setJobDescription('');
    setResult(null);
    setErrorMessage('');
    if (inputRef.current) inputRef.current.value = '';
  }, []);

  return (
    <div className="uploader-container">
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

      <div className="jd-section">
        <label className="jd-label" htmlFor="job-description">
          Job Description <span className="jd-required">*</span>
        </label>
        <textarea
          id="job-description"
          className="jd-textarea"
          placeholder="Paste the full job description here…"
          value={jobDescription}
          onChange={(e) => setJobDescription(e.target.value)}
          rows={8}
        />
        {jobDescription.trim().length > 0 && (
          <p className="jd-char-count">{jobDescription.trim().length} characters</p>
        )}
      </div>

      {uploadState === 'error' && (
        <p className="status-error">{errorMessage}</p>
      )}

      <div className="uploader-actions">
        {selectedFile && uploadState !== 'uploading' && (
          <button
            className="btn btn-primary"
            onClick={handleSubmit}
            disabled={!selectedFile || !jobDescription.trim()}
            title={!jobDescription.trim() ? 'Paste a job description first' : undefined}
          >
            {uploadState === 'success' ? 'Re-evaluate' : 'Evaluate Resume'}
          </button>
        )}
        {uploadState === 'uploading' && (
          <button className="btn btn-primary" disabled>
            <span className="spinner" /> Evaluating…
          </button>
        )}
        {(selectedFile || result) && (
          <button className="btn btn-ghost" onClick={reset}>
            Clear
          </button>
        )}
      </div>

      {result && <EvaluationResult result={result} />}
    </div>
  );
}
