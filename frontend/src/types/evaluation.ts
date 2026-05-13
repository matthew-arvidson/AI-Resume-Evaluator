export interface CandidateEvaluation {
  fit_score: number;
  reasoning: string;
  status: 'proceed' | 'reject';
}
