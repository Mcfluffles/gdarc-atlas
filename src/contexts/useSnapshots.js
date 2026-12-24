import { useEffect, useMemo, useState } from 'react';
import { gatewayNetwork } from '../utils/gateways';
import { session } from '../utils/client';
import { cadence, layers, hour } from '../utils/releases';

const empty = {};
const bundled = { // 08B provenance. Gateway retrieval is recorded in each 08C row.
  planets:Date.parse('2026-12-24T05:06:10.842Z'),
  population:Date.parse('2026-12-24T05:06:15.198Z')
};

export function useSnapshots(systems, planets, population) {
  const [source,setSource] = useState({});
  const [release,setRelease] = useState({});
  const [now,setNow] = useState(Date.now);
  useEffect(() => {
    let cancelled = false;
    fetch(process.env.PUBLIC_URL + '/gateways.json').then(async response => {
      if (!response.ok) throw Error();
      const gateways = await response.json();
      if (!cancelled) setSource({ gateways, enabled:response.headers?.get('X-Atlas-Snapshots') === '1' });
    }).catch(() => { if (!cancelled) setSource({ failed:true }); });
    return () => { cancelled = true; };
  }, []);
  const fallback = useMemo(() => {
    if (!systems.length || !planets.length || !source.gateways) return {};
    try { return { network:gatewayNetwork(source.gateways,systems,planets) }; }
    catch { return { failed:true }; }
  }, [systems,planets,source]);

  useEffect(() => {
    const client = source.enabled && population && fallback.network ?
      session({ systems,planets,population,gateways:source.gateways },setRelease) : null;
    function check() {
      if (!document.hidden) {
        setNow(Date.now());
        client?.check();
      }
    }
    check();
    const timer = setInterval(check,15*60000);
    document.addEventListener('visibilitychange',check);
    window.addEventListener('pageshow',check);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('pageshow',check);
      client?.stop();
    };
  }, [systems,planets,population,source,fallback]);

  const worlds = useMemo(() => release.planets ?
    planets.map((p,i) => ({ ...p, CurrentCOGCProgram:undefined, CurrentCOGCProgramEndTime:undefined,
      COGCUpkeeps:undefined, UpkeepSeenAt:undefined, ChamberEvidence:undefined, ...release.planets.data[i] })) :
    planets, [release.planets,planets]);
  const planetData = useMemo(() => Object.groupBy(worlds,p => p.SystemId),[worlds]);
  const status = {};
  for (const name of layers) {
    const ref = release.manifest?.layers[name], job = release.manifest?.attempts[name];
    const fallbackTime = name === 'gateways' ? Date.parse(source.gateways?.[0]?.RetrievedAt) : bundled[name];
    const fetched = ref ? (job.checked === ref.digest && Number.isSafeInteger(job.success) ? job.success : ref.fetched) : fallbackTime;
    const age = Math.max(0,now-fetched);
    const stale = !fetched || age > 2*cadence[name];
    const outcome = release.offline ? 'Unavailable' : job?.outcome || (source.enabled ? 'Checking' : 'Updates off');
    const held = release.offline || release.manifest?.paused || job?.outcome !== 'ok' || stale;
    status[name] = { fetched, hours:Math.floor(age/hour), stale, outcome, source:!ref ? 'Bundled' : held ? 'Last good' : 'Current' };
  }
  return { planetData, populationData:release.population?.data || population || empty,
    network:release.gateways?.network || fallback.network, networkFailed:source.failed || fallback.failed,
    snapshots:{ status, paused:release.manifest?.paused, offline:release.offline } };
}
