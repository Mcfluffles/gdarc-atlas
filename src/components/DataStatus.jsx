import { useContext } from 'react';
import { GraphContext } from '../contexts/GraphContext';

const labels = { gateways:'Gateways', planets:'Planets & COGC', population:'Workforce' };
export default function DataStatus() {
  const { snapshots } = useContext(GraphContext);
  if (!snapshots) return null;
  return <details className="data-status">
    <summary>Data status{snapshots.offline ? ' · Offline' : snapshots.paused ? ' · Paused' : ''}</summary>
    <div>{Object.entries(snapshots.status).map(([key,s]) => <section key={key}>
      <strong>{labels[key]}</strong> · {s.source}{s.stale && ' · Stale'}
      <span>{s.fetched ? 'Fetched ' + new Date(s.fetched).toISOString().slice(0,16).replace('T',' ') +
        ' UTC · ' + (s.hours ? s.hours + 'h ago' : '<1h ago') : 'Fetch time unavailable'}</span>
      <span>Refresh · {s.outcome}</span>
    </section>)}</div>
    FNAR observations can predate retrieval. Verify availability in game.
  </details>;
}
