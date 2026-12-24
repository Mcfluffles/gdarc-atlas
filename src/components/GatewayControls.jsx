import React from 'react';
import { useMapMode, GATEWAY_STRATEGIES } from '../contexts/MapModeContext';

const GatewayControls = () => {
  const { gatewayData, setGatewayStrategy, clearAllGateways, toggleMode } = useMapMode();

  return (
    <div className="gateway-controls" role="group" aria-label="Gateway planning">
      <strong>Gateway planning</strong>
      <div className="strategy-toggle">
        <button
          className={`toggle-token ${gatewayData.strategy === GATEWAY_STRATEGIES.SINGLE ? 'active' : ''}`}
          aria-pressed={gatewayData.strategy === GATEWAY_STRATEGIES.SINGLE}
          onClick={() => setGatewayStrategy(GATEWAY_STRATEGIES.SINGLE)}

        >
          Single Origin
        </button>
        <button
           className={`toggle-token ${gatewayData.strategy === GATEWAY_STRATEGIES.DUAL ? 'active' : ''}`}
           aria-pressed={gatewayData.strategy === GATEWAY_STRATEGIES.DUAL}
          onClick={() => setGatewayStrategy(GATEWAY_STRATEGIES.DUAL)}

        >
          Dual Origin (Midpoint)
        </button>
      </div>

      <button className="clear-button" onClick={clearAllGateways}>
        Clear Selection
      </button>

      <button className="exit-gateway" onClick={toggleMode}>
        Exit Gateway Mode
      </button>
    </div>
  );
};

export default GatewayControls;
