import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CollegeRecords from './components/CollegeRecords';
import sample from './__fixtures__/atlas-peerages.json';
import { collegeOrigin, peeragesUrl, readPublication } from './utils/college';

const [active, vacant] = sample.peerages;
const arms = { title: 'Test arms', path: '/registers/arms/' + 'a'.repeat(32) };
const dormant = {
  ...vacant, id: 'arclight', title: 'Duchy of Arclight', status: 'Dormant',
  path: '/registers/peerages/' + '5'.repeat(32)
};
const publication = (...peerages) => ({ ...sample, peerages });
const ok = data => ({ status: 200, json: async () => data });
const panel = (key = 'devoid') => <StrictMode><CollegeRecords key={key} duchyKey={key} /></StrictMode>;
const original = global.fetch;
beforeEach(() => { global.fetch = jest.fn(); });
afterEach(() => {
  global.fetch = original;
  jest.useRealTimers();
});

test('validates the whole collection and resolves by stable ID regardless of order', () => {
  const complete = publication(vacant, dormant, active);
  expect(readPublication(complete, 'arclight').entry).toBe(dormant);
  expect(readPublication(complete, 'devoid').entry).toBe(active);
  expect(readPublication({ ...sample, asOf: '2024-02-29' }, 'march').entry).toBe(vacant);
  expect(readPublication(sample, 'arclight').entry).toBeUndefined();
  expect(readPublication(publication(), 'march').entry).toBeUndefined();
});

test('rejects invalid metadata, even a single bad entry or inconsistent holder', () => {
  for (const data of [
    null, {}, { ...sample, version: '1' }, { ...sample, version: 2 }, { ...sample, peerages: {} },
    ...['2026-02-29', '2024-04-31', '2026-1-01', '2026-10-01Z', 42].map(asOf => ({ ...sample, asOf })),
    publication(active, active), publication(vacant, { ...dormant, path: vacant.path }),
    ...[
      { title: 'Luminary' }, { id: 'unknown' }, { status: '' }, { status: 3 },
      { status: 'Vacant' }, { status: 'Ended' }, { holder: undefined },
      { holder: { ...active.holder, detail: null } }, { arms: [arms, arms] },
      { arms: 'invalid' }, { instruments: [arms] }, { arms: active.instruments },
      { arms: ['a','b','c','d'].map(c => ({ ...arms, path: '/registers/arms/' + c.repeat(32) })) },
      { holder: { ...active.holder, path: active.path } }
    ].map(change => publication(vacant, { ...active, ...change }))
  ]) expect(() => readPublication(data, 'march')).toThrow();
});

test('only accepts exact section-specific public paths', () => {
  const path = active.path;
  for (const unsafe of [
    collegeOrigin + path, '//example.org' + path, '/..' + path, '/.' + path,
    path.replace('1', '%31'), '/staff' + path, '/media' + path, path + '#more', path + '?next=/',
    path.slice(0, -1), path + 'a', path.replace('1', 'A'), active.holder.path, null
  ]) expect(() => readPublication(publication({ ...active, path: unsafe }), 'devoid')).toThrow();
});

test('one anonymous GET renders the shared fixture with safe public links', async () => {
  fetch.mockResolvedValue(ok(sample));
  const view = render(panel());
  expect(screen.getByText(/Loading College/)).toBeInTheDocument();
  expect(await screen.findByText('Active')).toBeInTheDocument();
  expect(screen.getByText(sample.asOf)).toBeInTheDocument();
  expect(screen.getByText(active.holder.detail)).toBeInTheDocument();
  expect(screen.queryByText('Armorial records')).toBeNull();
  expect(screen.getAllByRole('link').map(link => {
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    return link.href;
  })).toEqual([active, active.holder, ...active.instruments].map(link => collegeOrigin + link.path));
  view.rerender(panel());
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(peeragesUrl, {
    credentials: 'omit', cache: 'no-store', redirect: 'error', signal: expect.any(AbortSignal)
  });
});

test('renders public detail literally and links arms separately', async () => {
  const detail = '<b>verbatim</b>';
  fetch.mockResolvedValue(ok(publication({ ...active, arms: [arms], holder: { ...active.holder, detail } })));
  render(panel());
  expect(await screen.findByText(detail)).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Test arms/ })).toHaveAttribute('href', collegeOrigin + arms.path);
});

test.each(['Active', 'Vacant', 'Dormant', 'Ended', 'Scheduled'])('%s without a holder', async status => {
  fetch.mockResolvedValue(ok(publication({ ...vacant, status })));
  render(panel('march'));
  expect(await screen.findByText(status)).toBeInTheDocument();
  expect(screen.queryByText('Current holder')).toBeNull();
  expect(Boolean(screen.queryByText('No holder is listed in the public entry.'))).toBe(status === 'Active');
});

test.each([503, 404, 'offline', 'malformed'])('%s offers search and retry', async error => {
  if (error === 'offline') fetch.mockRejectedValueOnce(new TypeError());
  else fetch.mockResolvedValueOnce(error === 'malformed' ? ok({}) : { status: error });
  fetch.mockResolvedValueOnce(ok(sample));
  render(panel());
  expect(await screen.findByText('College records are temporarily unavailable.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: /Search the College/ })).toHaveAttribute('href',
    collegeOrigin + '/registers?section=peerages&q=Duchy+of+Devoid');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('Active')).toBeInTheDocument();
});

test('timeout aborts and ignores late completion', async () => {
  jest.useFakeTimers();
  let finish;
  fetch.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  render(panel());
  await act(async () => { await Promise.resolve(); jest.advanceTimersByTime(6000); });
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => finish(ok(sample)));
  expect(screen.getByText(/temporarily unavailable/)).toBeInTheDocument();
});

test('withdrawal on history restore clears old facts and deduplicates visibility events', async () => {
  fetch.mockResolvedValueOnce(ok(sample)).mockResolvedValueOnce(ok(publication()));
  render(panel());
  expect(await screen.findByText(active.holder.detail)).toBeInTheDocument();
  fireEvent(window, new Event('pagehide'));
  expect(screen.queryByText(active.holder.detail)).toBeNull();
  fireEvent(window, Object.assign(new Event('pageshow'), { persisted: true }));
  fireEvent(document, new Event('visibilitychange'));
  expect(await screen.findByText('No matching public entry.')).toBeInTheDocument();
  expect(screen.queryByText(/Vacant|Active|Sample Herald/)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(2);
});

test('an obsolete response cannot overwrite a different duchy', async () => {
  let finish;
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }))
    .mockResolvedValueOnce(ok(sample));
  const view = render(panel());
  await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  view.rerender(panel('march'));
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(await screen.findByText('Vacant')).toBeInTheDocument();
  await act(async () => finish(ok(sample)));
  expect(screen.getByText('Vacant')).toBeInTheDocument();
  expect(screen.queryByText('Active')).toBeNull();
});

test('visible again after losing connectivity never restores an earlier holder', async () => {
  fetch.mockResolvedValueOnce(ok(sample)).mockRejectedValueOnce(new TypeError());
  render(panel());
  await screen.findByText(active.holder.detail);
  const hidden = jest.spyOn(document, 'hidden', 'get');
  try {
    hidden.mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.queryByText(active.holder.detail)).toBeNull();
    hidden.mockReturnValue(false);
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText(/temporarily unavailable/)).toBeInTheDocument();
    expect(screen.queryByText(/Active|Sample Herald/)).toBeNull();
  } finally {
    hidden.mockRestore();
  }
});
