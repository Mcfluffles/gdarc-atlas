import { useSnapshots } from './useSnapshots';
import React, { createContext, useState, useEffect, useMemo } from 'react';

export const GraphContext = createContext();

export const GraphProvider = ({ children }) => {
  const [graphError, setGraphError] = useState(false);
  const [graph, setGraph] = useState({ nodes: {}, edges: [] });
  const [materials, setMaterials] = useState({});
  const [selectedSystems, setSelectedSystems] = useState([]);
  const [locationsFailed, setLocationsFailed] = useState(false);
  const [planets, setPlanets] = useState([]);
  const [systems, setSystems] = useState([]);
  const [population, setPopulation] = useState(null);
  const universeData = useMemo(() => Object.groupBy(systems,s => s.SystemId),[systems]);
  const snapshots = useSnapshots(systems,planets,population);

  useEffect(() => {
    console.log('Fetching graph data');
    fetch(`${process.env.PUBLIC_URL}/graph_data.json`)
      .then(response => {
        if (!response.ok) throw Error('Graph unavailable');
        return response.json();
      })
      .then(data => {
        if (!data.systems || !Array.isArray(data.edges)) throw Error('Invalid graph');
        setGraph(data);
      })
      .catch(error => {
        setGraphError(true);
      });

    fetch(`${process.env.PUBLIC_URL}/material_data.json`)
      .then(response => response.json())
      .then(data => {
        setMaterials(data);
      })
      .catch(error => {
        console.error('Error fetching material data:', error);
      });

    fetch(`${process.env.PUBLIC_URL}/prun_universe_data.json`)
      .then(response => response.json())
      .then(data => {
        if (!Array.isArray(data) || !data.length) throw Error('Empty location data');
        setSystems(data);
      })
      .catch(error => {
        setLocationsFailed(true);
        console.error('Error fetching universe data:', error);
      });

    // Fetch planet data`
    fetch(`${process.env.PUBLIC_URL}/planet_data.json`)
      .then(response => response.json())
      .then(data => {
        if (!Array.isArray(data) || !data.length) throw Error('Empty location data');
        setPlanets(data);
      })
      .catch(error => {
        setLocationsFailed(true);
        console.error('Error fetching planet data:', error);
      });

    // Fetch Population Data
    fetch(`${process.env.PUBLIC_URL}/population_data.json`)
      .then(response => response.json())
      .then(data => {
        setPopulation(data);
      })
      .catch(error => {
        console.warn('Population data not loaded or file missing', error);
      });

  }, []);

  return (
    <GraphContext.Provider
      value={{
        graph,
        setGraph,
        materials,
        setMaterials,
        selectedSystems,
        setSelectedSystems,
        graphError,
        locationsFailed,
        universeData,
        ...snapshots
      }}
    >
      {children}
    </GraphContext.Provider>
  );
};