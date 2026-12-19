import React, { useState } from 'react';
import UniverseMap from './components/UniverseMap';
import StandardControls from './components/StandardControls';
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

  return (
    <div className="App">
      <header className="App-header">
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
          <button aria-expanded={toolsOpen} aria-controls="tools" onClick={() => setToolsOpen(!toolsOpen)}>
            {toolsOpen ? 'Close tools' : 'Map tools'}
          </button>
        </div>
        <div id="tools" className={toolsOpen ? 'expanded' : ''}>
          {activeMode === MAP_MODES.STANDARD ? <StandardControls /> : <GatewayControls />}
        </div>
      </header>
      
      <div className="main-content">
        <UniverseMap shield={shield} />
      </div>
      <footer>Prosperous Universe · Based on <a href="https://github.com/Taiyi-94/prun_universe_map">Taiyi-94’s map</a></footer>
    </div>
  );
};

export default App;