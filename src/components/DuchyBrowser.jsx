import { useContext, useLayoutEffect, useRef, useState } from 'react';
import { SelectionContext } from '../contexts/SelectionContext';
import { GraphContext } from '../contexts/GraphContext';
import duchies from '../territories.json';
import CollegeRecords from './CollegeRecords';

const assigned = duchy => Object.values(duchy.sectors).flat().length;

function DuchyProfile({ duchyKey, members, select }) {
  const { universeData } = useContext(GraphContext);
  const { isPathfindingEnabled } = useContext(SelectionContext);
  const duchy = duchies[duchyKey];
  const systems = new Map();
  for (const [id, member] of members) {
    if (member.duchyKey === duchyKey) {
      systems.set(member.code, { id, name: universeData[id]?.[0]?.Name });
    }
  }
  const total = assigned(duchy);
  return <>
    <h2 tabIndex={-1} style={{ color: duchy.color }}>{duchy.name}</h2>
    {duchy.designation && <p>Alternate designation · {duchy.designation}</p>}
    <p>{total} assigned systems{systems.size !== total && <strong> · {systems.size} available</strong>}</p>
    {isPathfindingEnabled && <p>Turn off Pathfinding to select a system from this list.</p>}
    {Object.entries(duchy.sectors).map(([sector, codes]) => (
      <details key={sector}>
        <summary>Sector {sector} <span>({codes.length})</span></summary>
        {codes.map(code => {
          const system = systems.get(code);
          return system ? (
            <button key={code} disabled={isPathfindingEnabled} onClick={() => select(system.id)}>
              {code}{system.name && system.name !== code && ' · ' + system.name}
            </button>
          ) : <p key={code}>{code} · Unavailable</p>;
        })}
      </details>
    ))}
    <CollegeRecords key={duchyKey} duchyKey={duchyKey} />
  </>;
}

function SpecialProfile({ entry, select, onFocus }) {
  const { universeData } = useContext(GraphContext);
  const { isPathfindingEnabled } = useContext(SelectionContext);
  const { record, claim, systems, points, warning } = entry;
  return <>
    <h2 tabIndex={-1} className="special-title">{record.name}</h2>
    <div className="special-profile">
      <strong>{record.status}</strong>
      {record.classification === 'neighbour' && record.polity && <div>{record.polity}</div>}
      {record.classification === 'dependency' && <div>{record.relationship} — {record.authority}</div>}
      {record.classification === 'special' && <div>{record.label}</div>}
      <p>{record.description}</p>
      {record.source && <p><a href={record.source}>Public source</a></p>}
      {warning && <p>Map unavailable — {warning}</p>}
      <button disabled={!points} onClick={() => onFocus(entry)}>Focus {record.shortName}</button>
      <p>{record.codes.length} systems{systems.size !== record.codes.length && ' · ' + systems.size + ' available'}</p>
      {isPathfindingEnabled && <p>Turn off Pathfinding to select a system from this list.</p>}
      <div className="choices">
        {[...new Set(record.codes)].map(code => {
          const system = systems.get(code);
          const name = system && universeData[system.id]?.[0]?.Name;
          return system ? (
            <button key={code} disabled={isPathfindingEnabled} onClick={() => select(system.id)}>
              {code}{name && name !== code && ' · ' + name}
            </button>
          ) : <p key={code}>{code} · Unavailable</p>;
        })}
      </div>
      {claim && <details className="claim-note">
        <summary>{claim.name}</summary>
        <p>{claim.description}</p>
        <p>Use Legend to show the claim on the map.</p>
      </details>}
    </div>
  </>;
}

function DirectoryGroups({ special, open }) {
  const groups = { Neighbours: [], 'Other designations': [] };
  for (const { record } of special?.entries.values() || []) {
    const group = record.classification === 'neighbour' ? 'Neighbours' : 'Other designations';
    groups[group].push(record);
  }
  return Object.entries(groups).map(([title, records]) => records.length > 0 && (
    <div key={title}>
      <h2>{title}</h2>
      {records.map(record => (
        <button key={record.id} data-profile={record.id} onClick={() => open(record.id)}>
          <strong className="special-title">{record.name}</strong>
          <span>{record.status} · {record.codes.length} systems</span>
        </button>
      ))}
    </div>
  ));
}

export default function DuchyBrowser({ members, special, onFocus, visible, renderPlanets, picker }) {
  const { selectedSystem, highlightSelectedSystem } = useContext(SelectionContext);
  const { universeData } = useContext(GraphContext);
  const member = members.get(selectedSystem);
  const designation = special?.lookup.get(selectedSystem);
  const system = universeData[selectedSystem]?.[0];
  const [menu, setMenu] = useState(!selectedSystem);
  const [profile, setProfile] = useState(null);
  const entry = special?.entries.get(profile);
  const panel = useRef(null);
  const focusTarget = useRef(null);

  // Only explicit panel navigation moves focus. Feed updates never do.
  useLayoutEffect(() => {
    if (!visible) return;
    panel.current.closest('.sidebar-content').scrollTop = 0;
    if (!focusTarget.current) return;
    panel.current.querySelector(focusTarget.current)?.focus();
    focusTarget.current = null;
  }, [menu, profile, visible]);

  function open(key) {
    focusTarget.current = 'h2';
    setProfile(key);
  }
  function back() {
    if (profile) {
      focusTarget.current = menu ? `[data-profile="${profile}"]` : '.explore-duchy';
      setProfile(null);
    } else {
      focusTarget.current = '.all-duchies';
      setMenu(false);
    }
  }
  function select(id) {
    highlightSelectedSystem(id);
    picker.current.focus();
  }

  if (!visible) return null;
  return (
    <div ref={panel} className="duchy-browser">
      {(profile || (menu && selectedSystem)) && (
        <button className="back-link" onClick={back}>
          ← Back to {profile && menu ? 'All duchies' : system?.NaturalId || 'system details'}
        </button>
      )}
      {entry ? (
        <SpecialProfile entry={entry} select={select} onFocus={onFocus} />
      ) : Object.hasOwn(duchies, profile) ? (
        <DuchyProfile duchyKey={profile} members={members} select={select} />
      ) : menu ? (
        <div className="peerages">
          <h2 tabIndex={-1}>Great Peerages</h2>
          <p>Explore a duchy or select a star to see its planets.</p>
          {Object.entries(duchies).map(([key, duchy]) => (
            <button key={key} data-profile={key} onClick={() => open(key)}>
              <strong style={{ color: duchy.color }}>{duchy.name}</strong>
              <span>{Object.keys(duchy.sectors).join(' · ')} — {assigned(duchy)} systems</span>
            </button>
          ))}
          <DirectoryGroups special={special} open={open} />
        </div>
      ) : <>
        <button className="all-duchies" onClick={() => { focusTarget.current = 'h2'; setMenu(true); }}>
          All duchies
        </button>
        <h2>{system?.Name || 'System details'}</h2>
        {!member && system?.NaturalId && system.Name !== system.NaturalId && <p>{system.NaturalId}</p>}
        {member && <div className="affiliation">
          <strong style={{ color: member.duchy.color }}>{member.duchy.name}</strong>
          <div>{member.code} · Sector {member.sector}</div>
          {member.duchy.designation && <div>Alternate designation · {member.duchy.designation}</div>}
          <button className="explore-duchy" onClick={() => open(member.duchyKey)}>Explore duchy</button>
        </div>}
        {designation && <div className="affiliation">
          <strong className="special-title">{designation.name}</strong>
          <div>{designation.status}</div>
          <button className="explore-duchy" onClick={() => open(designation.id)}>
            {designation.classification === 'neighbour' ? 'Explore ' + designation.shortName : 'View designation'}
          </button>
        </div>}
        {renderPlanets()}
      </>}
    </div>
  );
}
