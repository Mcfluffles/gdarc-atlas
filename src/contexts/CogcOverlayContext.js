import React, { createContext, useContext, useMemo } from 'react';
import { SearchContext } from './SearchContext';
import { cogcPrograms } from '../constants/cogcPrograms';
import { matchesProgram, urgency } from '../utils/snapshot';
import { planetCode } from '../utils/searchFilters';

const CogcOverlayContext = createContext();

export function groupChambers(resolutions, results, program) {
  const systems = new Map(), matches = new Set(), counts = Object.fromEntries(urgency.map(k => [k,0]));
  const planets = new Set(results?.map(planetCode));
  const entire = new Set(results?.filter(r => r.type === 'system').map(r => r.id));
  let stale = 0;
  for (const [p,r] of resolutions) {
    if (results && !entire.has(p.SystemId) && !planets.has(p.PlanetNaturalId)) continue;
    if (!matchesProgram(r,program) || matches.has(p.PlanetNaturalId)) continue;
    matches.add(p.PlanetNaturalId);
    counts[r.upkeep]++;
    if (r.stale) stale++;
    const group = systems.get(p.SystemId) || { count:0, state:r.upkeep, stale:false };
    group.count++;
    if (urgency.indexOf(r.upkeep) < urgency.indexOf(group.state)) group.state = r.upkeep;
    group.stale ||= r.stale;
    systems.set(p.SystemId,group);
  }
  return {systems,matches,counts,stale};
}

export const CogcOverlayProvider = ({ children }) => {
  const { chambers, searchResults, hasSearch, mode, setMode, overlayProgram, setOverlayProgram } = useContext(SearchContext);
  const program = cogcPrograms.find(p => p.display === overlayProgram).value;
  const groups = useMemo(() => groupChambers(chambers,hasSearch ? searchResults : null,
    mode === 'program' ? program : 'ALL'),[chambers,hasSearch,searchResults,mode,program]);
  return <CogcOverlayContext.Provider value={{ ...groups, mode, setMode, overlayProgram, setOverlayProgram }}>
    {children}
  </CogcOverlayContext.Provider>;
};

export const useCogcOverlay = () => useContext(CogcOverlayContext);
