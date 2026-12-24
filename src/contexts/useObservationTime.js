import { useEffect, useState } from 'react';
import { staleAfter } from '../utils/snapshot';

// One clock for all consumers. Browser sleep can skip multiple boundaries.
export default function useObservationTime(planets, population) {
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
      for (const rows of Object.values(planets || {})) {
        for (const planet of rows) {
          for (const interval of planet.COGCPrograms || []) {
            consider(interval.StartEpochMs);
            consider(interval.EndEpochMs);
          }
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
  }, [planets, population]);
  return now;
}
