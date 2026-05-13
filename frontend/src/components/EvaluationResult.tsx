import type { CandidateEvaluation } from '../types/evaluation';
import './EvaluationResult.css';

interface Props {
  result: CandidateEvaluation;
}

export default function EvaluationResult({ result }: Props) {
  const isProceed = result.status === 'proceed';

  return (
    <div className={`eval-card ${isProceed ? 'proceed' : 'reject'}`}>
      <div className="eval-header">
        <div className="eval-badge">{isProceed ? 'Proceed' : 'Reject'}</div>
        <div className="eval-score">
          <span className="score-value">{result.fit_score}</span>
          <span className="score-label">/100</span>
        </div>
      </div>
      <div className="eval-reasoning">
        <p className="reasoning-label">AI Reasoning</p>
        <p className="reasoning-text">{result.reasoning}</p>
      </div>
    </div>
  );
}
