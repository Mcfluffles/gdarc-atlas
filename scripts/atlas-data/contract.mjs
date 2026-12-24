// Only scalar allowlisted fields may leave the importer. Never coerce null or missing to zero.
export function check(condition, message) {
  if (!condition) throw Error(message);
}

export function list(value, where, nonempty = false) {
  check(Array.isArray(value) && (!nonempty || value.length), where + ': expected ' + (nonempty ? 'nonempty ' : '') + 'array');
  return value;
}

export function record(value, where) {
  check(value && typeof value === 'object' && !Array.isArray(value), where + ': expected object');
  return value;
}

export function string(value, where) {
  check(typeof value === 'string' && value.trim() && value.length <= 512, where + ': expected nonempty string');
  return value;
}

export function number(value, where, min = -Infinity, max = Infinity) {
  check(Number.isFinite(value) && value >= min && value <= max, where + ': invalid number');
  return value;
}

export function integer(value, where, min = 0) {
  check(Number.isSafeInteger(value) && value >= min, where + ': invalid integer');
  return value;
}

export function bool(value, where) {
  check(typeof value === 'boolean', where + ': expected boolean');
  return value;
}

export function epoch(value, where, legacy = false) {
  string(value, where);
  // Old snapshots sometimes omit Z. Only their timestamps get this UTC convention.
  const iso = legacy && !/Z$|[+-]\d\d:\d\d$/.test(value) ? value + 'Z' : value;
  const ms = Date.parse(iso);
  check(/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d+)?(Z|[+-]\d\d:\d\d)$/.test(iso)
    && Number.isFinite(ms) && new Date(iso.slice(0, 10)).toISOString().slice(0, 10) === iso.slice(0, 10),
  where + ': invalid timestamp');
  return ms;
}

export const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
export const by = key => (a, b) => compare(a[key], b[key]);
export const select = (row, keys) => Object.fromEntries(keys.filter(k => Object.hasOwn(row, k)).map(k => [k, row[k]]));

export function unique(map, id, value, where) {
  string(id, where);
  check(!map.has(id), where + ': duplicate ' + id);
  map.set(id, value);
}

export function index(rows, key, where, allowEmpty = false) {
  const result = new Map();
  for (const row of list(rows, where, !allowEmpty)) unique(result, record(row, where)[key], row, where + '.' + key);
  return result;
}

export function fields(row, where, schema, optional = false) {
  const result = {};
  for (const [key, validate] of Object.entries(schema)) {
    if (optional && !Object.hasOwn(row, key)) continue;
    result[key] = optional && row[key] === null ? null : validate(row[key], where + '.' + key);
  }
  return result;
}

export const positive = (v, k) => number(v, k, 0);
export const fraction = (v, k) => number(v, k, 0, 1);
export const date = (v, k) => { epoch(v, k); return v; };
export const stamp = (v, k) => { epoch(v, k, true); return v; };
export const tiers = ['Pioneer', 'Settler', 'Technician', 'Engineer', 'Scientist'];
export const systemFields = {
  SystemId: string, NaturalId: string, Name: string, SectorId: string, SubSectorId: string,
  PositionX: number, PositionY: number, PositionZ: number, Type: string
};
export const starFields = { Luminosity: positive, Mass: positive, MassSol: positive, MeteoroidDensity: positive };
export const environment = {
  Gravity: positive, Temperature: number, Pressure: positive, Surface: bool, Fertility: number,
  HasLocalMarket: bool, HasWarehouse: bool, HasShipyard: bool, HasChamberOfCommerce: bool, HasAdministrationCenter: bool
};
export const gatewayFields = {
  GatewayId: string, NaturalId: string, Name: string, LocationNaturalId: string, OperationalState: string
};
export const technical = {
  Established: date, LinkEstablished: date, LinkStatus: string, OutgoingLink: string, UpgradeStatus: string,
  UpgradeCreated: date, JumpsPerDay: positive, MaxShipVolume: positive, LinkingRadius: positive,
  CapacityUpgrades: positive, VolumeUpgrades: positive, DistanceUpgrades: positive,
  UpgradeCurrentCapacity: positive, UpgradeCurrentVolume: positive, UpgradeCurrentDistance: positive,
  UpgradeTargetCapacity: positive, UpgradeTargetVolume: positive, UpgradeTargetDistance: positive,
  FuelPerJump: positive, AvailableFuelUnits: positive, MaxFuelUnits: positive
};

export function gateway(row, legacy = false) {
  const id = row.GatewayId;
  const value = {
    ...fields(row, id, gatewayFields), ...fields(row, id, technical, true),
    Timestamp: (legacy ? stamp : date)(row.Timestamp, id)
  };
  if (Object.hasOwn(row, 'IncomingLinks')) {
    value.IncomingLinks = row.IncomingLinks === null ? null :
      list(row.IncomingLinks, id).map(link => string(link, id)).sort();
    check(!value.IncomingLinks || new Set(value.IncomingLinks).size === value.IncomingLinks.length, id + ': duplicate incoming');
  }
  return value;
}

export function requirements(values, where, materials) {
  const items = index(values, 'MaterialId', where + '.BuildRequirements', true);
  return [...items.values()].map(row => {
    const required = fields(row, where, { MaterialId: string, MaterialTicker: string, MaterialAmount: positive });
    check(materials.get(row.MaterialId)?.Ticker === row.MaterialTicker, where + ': unknown build material ' + row.MaterialId);
    return { ...required, ...fields(row, where, {
      MaterialName: string, MaterialCategory: string, MaterialWeight: positive, MaterialVolume: positive
    }, true) };
  }).sort(by('MaterialId'));
}

export function resources(values, where, materials, legacy = false) {
  const items = index(values, 'MaterialId', where + '.Resources', true);
  return [...items.values()].map(row => {
    const { MaterialId } = row;
    check(materials.has(MaterialId), where + ': unknown resource ' + MaterialId);
    const ResourceType = legacy ? row.ResourceType : row.Type;
    check(['MINERAL', 'GASEOUS', 'LIQUID'].includes(ResourceType), where + ': invalid resource type');
    return { MaterialId, ResourceType, Factor: fraction(legacy ? row.Factor : row.Concentration, where + '.concentration') };
  }).sort(by('MaterialId'));
}

export function programs(values, where, legacy = false) {
  return list(values, where + '.COGCPrograms').map(row => {
    record(row, where);
    const type = legacy ? row.ProgramType : row.Type;
    const StartEpochMs = legacy ? integer(row.StartEpochMs, where) : epoch(row.StartTime, where);
    const EndEpochMs = legacy ? integer(row.EndEpochMs, where) : epoch(row.EndTime, where);
    check(StartEpochMs < EndEpochMs, where + ': invalid COGC interval');
    return { ProgramType: type === null ? null : string(type, where), StartEpochMs, EndEpochMs };
  }).sort((a, b) => a.StartEpochMs - b.StartEpochMs || a.EndEpochMs - b.EndEpochMs || compare(a.ProgramType ?? '', b.ProgramType ?? ''));
}
