import duchies from '../territories.json';

export const collegeOrigin = 'https://heralds.gdarc.space';
export const peeragesUrl = collegeOrigin + '/api/public/atlas/v1/peerages';

export function collegeSearch(title) {
  const params = new URLSearchParams({ section: 'peerages', q: title });
  return collegeOrigin + '/registers?' + params;
}

const text = value => typeof value === 'string' && value.trim().length > 0;

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function validLink(link, section) {
  return text(link?.title) && typeof link.path === 'string' &&
    new RegExp(`^/registers/${section}/[0-9a-f]{32}$`).test(link.path);
}

function validList(links, section) {
  return Array.isArray(links) && links.length <= 3 &&
    links.every(link => validLink(link, section)) &&
    new Set(links.map(link => link.path)).size === links.length;
}

// Validate the entire publication before trusting any of its entries.
export function readPublication(data, duchyKey) {
  const invalid = new Error('Invalid College publication');
  if (data?.version !== 1 || !validDate(data.asOf) ||
      !Array.isArray(data.peerages) || data.peerages.length > Object.keys(duchies).length) throw invalid;

  const entries = new Map();
  const paths = new Set();
  for (const entry of data.peerages) {
    if (!validLink(entry, 'peerages')) throw invalid;
    const { id, title, status, path, holder, instruments, arms } = entry;
    if (typeof id !== 'string' || !Object.hasOwn(duchies, id) || entries.has(id) ||
        paths.has(path) || title !== duchies[id].name || !text(status) || status.trim() !== status ||
        !validList(instruments, 'instruments') || !validList(arms, 'arms')) throw invalid;
    if (holder !== null && (status !== 'Active' || !validLink(holder, 'people') ||
        typeof holder.detail !== 'string')) throw invalid;
    entries.set(id, entry);
    paths.add(path);
  }
  return { asOf: data.asOf, entry: entries.get(duchyKey) };
}
