import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import duchies from '../territories.json';
import { collegeOrigin, collegeSearch, peeragesUrl, readPublication } from '../utils/college';

function usePublication(duchyKey) {
  const [result, setResult] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current;
    function cancel() {
      if (!current) return;
      clearTimeout(current.timer);
      current.controller.abort();
      current = null;
    }

    async function refresh() {
      if (current || document.hidden) return;
      setResult(null);
      const controller = new AbortController();
      const request = { controller };
      current = request;
      // Coalesce simultaneous restore events and skip discarded StrictMode mounts.
      await Promise.resolve();
      if (current !== request) return;
      request.timer = setTimeout(() => {
        cancel();
        setResult({ unavailable: true });
      }, 6000);
      try {
        const response = await fetch(peeragesUrl, {
          credentials: 'omit', cache: 'no-store', redirect: 'error', signal: controller.signal
        });
        if (response.status !== 200) throw new Error('College unavailable');
        const publication = readPublication(await response.json(), duchyKey);
        if (current === request) setResult(publication);
      } catch {
        if (current === request) setResult({ unavailable: true });
      } finally {
        clearTimeout(request.timer);
        if (current === request) current = null;
      }
    }

    function hide() {
      cancel();
      setResult(null);
    }
    function visibility() {
      if (document.hidden) hide();
      else refresh();
    }
    function restore(event) {
      if (event.persisted) refresh();
    }
    refresh();
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    window.addEventListener('pageshow', restore);
    return () => {
      cancel();
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      window.removeEventListener('pageshow', restore);
    };
  }, [duchyKey, attempt]);

  return [result, () => setAttempt(n => n + 1)];
}

function RegisterLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink size={13} aria-hidden="true" /><span className="line-description"> (opens in new tab)</span>
    </a>
  );
}

function Related({ heading, links }) {
  if (!links.length) return null;
  return <>
    <h4>{heading}</h4>
    <ul>{links.map(link => (
      <li key={link.path}><RegisterLink href={collegeOrigin + link.path}>{link.title}</RegisterLink></li>
    ))}</ul>
  </>;
}

function Publication({ entry, asOf }) {
  const { holder, status } = entry;
  return <>
    <p><strong>{status}</strong> · Register as of <time dateTime={asOf}>{asOf}</time></p>
    <RegisterLink href={collegeOrigin + entry.path}>View peerage</RegisterLink>
    {holder && <>
      <h4>Current holder</h4>
      <RegisterLink href={collegeOrigin + holder.path}>{holder.title}</RegisterLink>
      {holder.detail && <p className="holder-detail">{holder.detail}</p>}
    </>}
    {status === 'Active' && !holder && <p>No holder is listed in the public entry.</p>}
    <Related heading="Supporting instruments" links={entry.instruments} />
    <Related heading="Armorial records" links={entry.arms} />
  </>;
}

export default function CollegeRecords({ duchyKey }) {
  const [result, retry] = usePublication(duchyKey);
  return (
    <section className="college-records" aria-labelledby="college-heading">
      <h3 id="college-heading">College of Heralds</h3>
      <div aria-live="polite">
        {!result ? <p>Loading College records…</p> : result.entry ? <Publication {...result} /> : <>
          {result.unavailable ? <>
            <p>College records are temporarily unavailable.</p>
            <button onClick={retry}>Retry</button>
          </> : <p>No matching public entry.</p>}
          <RegisterLink href={collegeSearch(duchies[duchyKey].name)}>Search the College</RegisterLink>
        </>}
      </div>
    </section>
  );
}
