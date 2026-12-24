import React, { useCallback, useState } from 'react';
import UniverseMap from './components/UniverseMap';
import StandardControls, { ActiveTools } from './components/StandardControls';
import GatewayControls from './components/GatewayControls';
import { GraphProvider } from './contexts/GraphContext';
import { SelectionProvider } from './contexts/SelectionContext';
import { SearchProvider } from './contexts/SearchContext';
import { CogcOverlayProvider } from './contexts/CogcOverlayContext';
import { DataPointProvider } from './contexts/DataPointContext';
import { MapModeProvider, useMapMode, MAP_MODES } from './contexts/MapModeContext';
import './App.css';
import './components/FilterCategories.css';
import './Atlas.css';

const App = () => {
  return (
    <GraphProvider>
      <SelectionProvider>
        <SearchProvider>
          <CogcOverlayProvider>
            <DataPointProvider>
              <MapModeProvider>
                 <AppContent />
              </MapModeProvider>
            </DataPointProvider>
          </CogcOverlayProvider>
        </SearchProvider>
      </SelectionProvider>
    </GraphProvider>
  );
};

const AppContent = () => {
  const [shield, setShield] = useState(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const { activeMode } = useMapMode();
  const [collapsed, collapse] = useState(() => window.innerWidth < 1100 || window.innerHeight <= 600);
  const setCollapsed = useCallback(value => {
    if (!value) setToolsOpen(false);
    collapse(value);
  }, []);

  React.useEffect(() => {
    if (!window.matchMedia) return;
    const desktop = window.matchMedia('(min-width: 1100px) and (min-height: 601px)');
    const closeDrawer = () => setToolsOpen(false);
    desktop.addEventListener('change', closeDrawer);
    return () => desktop.removeEventListener('change', closeDrawer);
  }, []);

  function dismiss(event) {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const legend = event.currentTarget.querySelector('.atlas-bar details[open]');
    if (toolsOpen) {
      setToolsOpen(false);
      event.currentTarget.querySelector('.identity button').focus();
    } else if (legend) {
      legend.open = false;
      legend.querySelector('summary').focus();
    } else if (!collapsed) {
      collapse(true);
      event.currentTarget.querySelector('.toggle-btn').focus();
    }
  }

  return (
    <div className="App gd" onKeyDown={dismiss}>
      <header className="App-header gd-dark" onBlur={event => {
        if (toolsOpen && event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setToolsOpen(false);
        }
      }}>
        <div className="identity">
          <div className="atlas-brand">
            <a href="https://gdarc.space/">
              <img src={`${process.env.PUBLIC_URL}/heraldry/ArclightEscutcheon.webp`} alt=""
                onLoad={event => setShield(event.currentTarget.src)}
                onError={event => { event.currentTarget.hidden = true; setShield(null); }} />
              Grand Duchy of Arclight
            </a>
            <h1>The Grand Ducal Atlas</h1>
          </div>
          <button aria-expanded={toolsOpen} aria-controls="tools" onClick={() => {
            if (!toolsOpen) collapse(true);
            setToolsOpen(!toolsOpen);
          }}>
            {toolsOpen ? 'Close tools' : 'Map tools'}
          </button>
        </div>
        {!toolsOpen && <ActiveTools compact />}
        <div id="tools" className={toolsOpen ? 'expanded' : ''}>
          {activeMode === MAP_MODES.STANDARD ? <StandardControls /> : <GatewayControls />}
        </div>
      </header>
      
      <div className="main-content gd-dark">
        <UniverseMap shield={shield} collapsed={collapsed} setCollapsed={setCollapsed} />
      </div>
      <footer className="gd-dark">Prosperous Universe · Based on <a href="https://github.com/Taiyi-94/prun_universe_map">Taiyi-94’s map</a></footer>
    </div>
  );
};

export default App;