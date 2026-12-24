import React, { createContext, useCallback, useReducer } from 'react';

export const SelectionContext = createContext();

const initial = {
  isPathfindingEnabled: false, selectedSystem: null, selectionRevision: 0,
  pathfindingSelection: [], comparing: false, volume: '', conventionalFirst: false
};

function select(state, action) {
  const endpoints = state.pathfindingSelection;
  switch (action.type) {
    case 'toggle':
      return { ...initial, isPathfindingEnabled: !state.isPathfindingEnabled, selectionRevision: state.selectionRevision };
    case 'compare':
      return { ...state, comparing: !state.comparing, conventionalFirst: false };
    case 'volume':
      return { ...state, volume: action.value, conventionalFirst: false };
    case 'itinerary':
      return { ...state, conventionalFirst: action.value };
    case 'clear':
      return { ...state, selectedSystem: null, pathfindingSelection: [], conventionalFirst: false };
    case 'reverse':
      return endpoints.length === 2 ? { ...state, pathfindingSelection: [...endpoints].reverse(), selectedSystem: endpoints[0] } : state;
    case 'pick': {
      const next = state.isPathfindingEnabled ? (endpoints.length === 2 ? [] : [...endpoints]) : [];
      if (state.isPathfindingEnabled) next.push(action.id);
      return { ...state, selectedSystem: action.id, selectionRevision: state.selectionRevision + 1,
        pathfindingSelection: next, conventionalFirst: false };
    }
    case 'replace': {
      const next = [...endpoints];
      next[action.index] = action.id;
      return { ...state, selectedSystem: next.at(-1), pathfindingSelection: next, conventionalFirst: false };
    }
    default: return state;
  }
}

export const SelectionProvider = ({ children }) => {
  const [state, dispatch] = useReducer(select, initial);
  const highlightSelectedSystem = useCallback(id => dispatch({ type: 'pick', id }), []);
  const togglePathfinding = useCallback(() => dispatch({ type: 'toggle' }), []);
  return <SelectionContext.Provider value={{ ...state, dispatch, togglePathfinding, highlightSelectedSystem }}>
    {children}
  </SelectionContext.Provider>;
};
