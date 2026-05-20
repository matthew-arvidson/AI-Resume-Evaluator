export interface CandidateEvaluation {
  fit_score: number;
  reasoning: string;
  status: 'proceed' | 'reject';
}

export interface JobPosting {
  id: number;
  title: string;
}

export interface JobMatch {
  job_title: string;
  fit_score: number;
  reasoning: string;
  status: 'proceed' | 'reject';
}

export interface StoredEvaluation {
  candidate_name: string;
  job_title: string;
  fit_score: number;
  reasoning: string;
  status: 'proceed' | 'reject';
}
