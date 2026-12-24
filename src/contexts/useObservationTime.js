import { evidenceTTL, dueSoon } from '../utils/chambers';
import { useEffect, useState } from 'react';
import { staleAfter } from '../utils/snapshot';

// One clock for all consumers. Browser sleep can skip multiple boundaries.
export default function useObservationTime(planets, population, fetched) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    let timer;
    function refresh() {
      clearTimeout(timer);
      const time = Date.now();
      setNow(time);
      let next = time + 86400000;
      function consider(ms) {
        if (ms > time && ms < next) next = ms;
      }
      consider(fetched + evidenceTTL + 1);
      for (const rows of Object.values(planets || {})) {
        for (const planet of rows) {
          for (const interval of planet.COGCPrograms || []) {
            consider(interval.StartEpochMs);
            consider(interval.EndEpochMs);
          }
          const due = Date.parse(planet.COGCUpkeeps?.[0]?.DueDate);
          consider(due - dueSoon);
          consider(due);
          consider(planet.ChamberEvidence?.seen + evidenceTTL);
          consider(planet.ChamberEvidence?.until);
          consider(planet.ChamberEvidence?.end);
          consider(planet.UpkeepSeenAt + evidenceTTL);
          consider(Date.parse(planet.COGCObservedAt || planet.Timestamp) + staleAfter + 1);
          consider(Date.parse(planet.CurrentCOGCProgramEndTime));
        }
      }
      for (const row of Object.values(population || {})) consider(row.Timestamp + staleAfter + 1);
      timer = setTimeout(refresh, next - time);
    }
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [planets, population, fetched]);
  return now;
}
