import React, { createContext, useState, useEffect } from 'react';

export const GraphContext = createContext();

export const GraphProvider = ({ children }) => {
  const [graphError, setGraphError] = useState(false);
  const [graph, setGraph] = useState({ nodes: {}, edges: [] });
  const [materials, setMaterials] = useState({});
  const [selectedSystems, setSelectedSystems] = useState([]);
  const [locationsFailed, setLocationsFailed] = useState(false);
  const [planetData, setPlanetData] = useState({});
  const [universeData, setUniverseData] = useState({});
  const [populationData, setPopulationData] = useState({});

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
        // Group planets by SystemId
        const groupedUniverseData = data.reduce((acc, system) => {
          if (!acc[system.SystemId]) {
            acc[system.SystemId] = [];
          }
          acc[system.SystemId].push(system);
          return acc;
        }, {});
        setUniverseData(groupedUniverseData);
      })
      .catch(error => {
        setLocationsFailed(true);
        console.error('Error fetching universe data:', error);
      });

    // Fetch planet data`
    fetch(`${process.env.PUBLIC_URL}/planet_data.json`)
      .then(response => response.json())
      .then(data => {
        // Group planets by SystemId
        const groupedPlanetData = data.reduce((acc, planet) => {
          if (!acc[planet.SystemId]) {
            acc[planet.SystemId] = [];
          }
          acc[planet.SystemId].push(planet);
          return acc;
        }, {});
        setPlanetData(groupedPlanetData);
      })
      .catch(error => {
        setLocationsFailed(true);
        console.error('Error fetching planet data:', error);
      });

    // Fetch Population Data
    fetch(`${process.env.PUBLIC_URL}/population_data.json`)
      .then(response => response.json())
      .then(data => {
        setPopulationData(data);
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
        planetData,
        universeData,
        populationData
      }}
    >
      {children}
    </GraphContext.Provider>
  );
};