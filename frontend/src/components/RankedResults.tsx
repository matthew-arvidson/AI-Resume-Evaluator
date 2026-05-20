import type { JobMatch } from '../types/evaluation';
import './RankedResults.css';

interface Props {
  matches: JobMatch[];
}

export default function RankedResults({ matches }: Props) {
  return (
    <div className="ranked-results">
      <p className="ranked-header">
        Matched against <strong>{matches.length}</strong> open position{matches.length !== 1 ? 's' : ''} — ranked by fit
      </p>
      {matches.map((match, i) => {
        const isProceed = match.status === 'proceed';
        return (
          <div key={match.job_title} className={`ranked-card ${isProceed ? 'proceed' : 'reject'}`}>
            <div className="ranked-card-header">
              <span className="ranked-rank">#{i + 1}</span>
              <span className="ranked-title">{match.job_title}</span>
              <div className="ranked-score">
                <span className="score-value">{match.fit_score}</span>
                <span className="score-label">/100</span>
              </div>
              <span className={`eval-badge ${isProceed ? 'proceed' : 'reject'}`}>
                {isProceed ? 'Proceed' : 'Reject'}
              </span>
            </div>
            <div className="ranked-reasoning">
              <p className="reasoning-label">AI Reasoning</p>
              <p className="reasoning-text">{match.reasoning}</p>
            </div>
          </div>
        );
      })}
    </div>
  );
}
