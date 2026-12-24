import React, { useContext } from 'react';
import { BasicFilters, AdvancedFilters } from './FilterCategories';
import UnifiedSearchField from './UnifiedSearchField';
import { territories, facilities } from '../utils/searchFilters';
import InfoTooltip from './InfoTooltip';
import { SearchContext } from '../contexts/SearchContext';
import { SelectionContext } from '../contexts/SelectionContext';
import { useMapMode, MAP_MODES, GATEWAY_STRATEGIES } from '../contexts/MapModeContext';
import { useDataPoints } from '../contexts/DataPointContext';
import { useCogcOverlay } from '../contexts/CogcOverlayContext';

export function ActiveTools({ compact = false }) {
  const { filters, unifiedSearchTerm, resourceThreshold, resourceTypeFilter, isRelativeThreshold, showAdvanced } = useContext(SearchContext);
  const { isPathfindingEnabled } = useContext(SelectionContext);
  const { isOverlayVisible } = useDataPoints();
  const { overlayProgram, mode } = useCogcOverlay();
  const { activeMode, gatewayData } = useMapMode();
  const items = activeMode === MAP_MODES.GATEWAY ? [
    'Gateway', gatewayData.strategy === GATEWAY_STRATEGIES.SINGLE ? 'Single Origin' : 'Dual Origin'
  ] : [
    isPathfindingEnabled && 'Pathfinding', isOverlayVisible && 'Data Overlay',
    mode === 'upkeep' && 'COGC upkeep', (mode === 'program' || filters.cogcProgram.length > 0) && overlayProgram,
    ...filters.upkeep, filters.staleOnly && 'Stale only', filters.territory !== 'all' && territories[filters.territory],
    ...filters.facilities.map(field => facilities[field]),
    filters.requireAvailablePlots && 'Available', filters.minStars > 0 && filters.minStars + '★',
    filters.planetType.includes('Fertile') && 'Fertile', filters.cogcProgram.length > 0 && 'COGC',
    filters.planetType.filter(x => x !== 'Fertile').length !== 2 && 'Planet type',
    ...['gravity', 'temperature', 'pressure'].filter(key => filters[key].length !== 2),
    resourceTypeFilter !== 'ALL' && resourceTypeFilter, isRelativeThreshold && 'Relative',
    resourceThreshold > 0 && (resourceThreshold * 100).toFixed(0) + '%', unifiedSearchTerm
  ].filter(Boolean);
  if (!compact && showAdvanced) return null;
  return items.length ? <div role="status" className={compact ? 'compact-only' : 'filter-summary'}>
    {items.join(' · ')}
  </div> : null;
}

export default function StandardControls() {
  const { clearSearch, showAdvanced, setShowAdvanced } = useContext(SearchContext);
  return (
    <div className="standard-controls-container">
      <div className="std-top-row">
        <div className="std-right-group">
          <UnifiedSearchField />
          <button className="clear-button" onClick={clearSearch}>Clear</button>
          <InfoTooltip />
        </div>
        <button className="filter-toggle" aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced(!showAdvanced)}>
          {showAdvanced ? 'Hide Advanced' : 'Advanced Options'}
        </button>
        <BasicFilters />
      </div>
      <ActiveTools />
      {showAdvanced && <AdvancedFilters />}
    </div>
  );
}
