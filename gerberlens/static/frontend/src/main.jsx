import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { invoke, router, view, rovo, Modal } from '@forge/bridge';
import Board, { layerNames } from './Board';
import { componentCategory } from './component-category.mjs';
import ImportDrawer from './ImportDrawer';
import { uploadHardware } from './upload';
import './style.css';

const toggles = Object.fromEntries(Object.keys(layerNames).map((k) => [k, true]));
const stateName = { blocker: 'Open blocker', active: 'In progress', done: 'Done', open: 'Open' };
async function call(name, input = {}) {
  const response = await invoke(name, input);
  if (response?.error) throw Error(response.error);
  if (response.data?.sourcePack) {
    const { openReview } = await import('../../../src/pcb/open-review.mjs');
    return openReview(response.data);
  }
  return response.data;
}
function Ticket({ id, children }) {
  return (
    <button className="ticket" onClick={() => router.open('/browse/' + encodeURIComponent(id))}>
      {children || id} ↗
    </button>
  );
}
function ComponentType({ reference }) {
  const category = componentCategory(reference);
  return category ? <span className="component-type">{category}</span> : null;
}
function Diff({ changes, comparable, onSelect, createTask, busy }) {
  const [team, setTeam] = useState('All');

  if (!comparable) return <p className="muted">Import two KiCad revisions to compare board changes.</p>;
  if (!changes.length) return <p>No cross-team changes detected.</p>;
  return (
    <div>
      <div className="team-filters">
        {['All', 'Mechanical', 'Firmware', 'Procurement'].map((t) => (
          <button key={t} aria-pressed={team === t} onClick={() => setTeam(t)}>
            {t} ({changes.filter((d) => t === 'All' || d.type.startsWith(t.toUpperCase())).length})
          </button>
        ))}
      </div>
      {changes
        .filter((d) => team === 'All' || d.type.startsWith(team.toUpperCase()))
        .map((d, i) => (
          <article className="change" key={i} onClick={() => onSelect(d.ref)}>
            <div className="section-head">
              <div className="component-label">
                <button className="ref" onClick={() => onSelect(d.ref)}>
                  {d.ref}
                </button>
                <ComponentType reference={d.ref} />
              </div>
              <span className={'badge ' + d.type.toLowerCase()}>{d.type.split('_')[0]}</span>
            </div>
            <p>{d.field}</p>
            <button
              disabled={busy}
              onClick={(e) => {
                e.stopPropagation();
                createTask(d.ref, d.ref + ' · ' + d.field + ' · ' + d.before + ' → ' + d.after);
              }}
            >
              Create task
            </button>
            <div className="delta">
              <span>{d.before || 'Empty'}</span>
              <b>→</b>
              <strong>{d.after || 'Empty'}</strong>
            </div>
          </article>
        ))}
    </div>
  );
}
function Links({ health, filterRef }) {
  if (!health) return <p className="muted">Reading Jira health…</p>;
  const tickets = health.linked.filter((i) => !filterRef || i.refs.includes(filterRef));
  if (!tickets.length)
    return (
      <p className="muted">
        {filterRef
          ? 'No linked Jira issues mention ' + filterRef + '.'
          : 'No Jira issues linked to this board.'}
      </p>
    );
  return (
    <div>
      {tickets.map((t) => (
        <article className="linked" key={t.key}>
          <div className="section-head">
            <Ticket id={t.key} />
            <span className={'status ' + t.state}>{t.status}</span>
          </div>
          <p>{t.summary}</p>
          {t.refs.length > 0 && <code>{t.refs.join(' · ')}</code>}
        </article>
      ))}
    </div>
  );
}
function Inspector({
  board,
  selected,
  onSelect,
  health,
  pins,
  mutate,
  busy,
  readOnly,
  createTask,
  revision,
  diff,
}) {
  const c = board?.components.find((c) => c.ref === selected),
    [note, setNote] = useState(''),
    [severity, setSeverity] = useState('warning'),
    [pinScope, setPinScope] = useState('all');
  const [query, setQuery] = useState(''),
    [composing, setComposing] = useState(false);
  useEffect(() => {
    setNote('');
    setComposing(false);
  }, [selected, revision]);
  if (!board) return <p className="muted">Component details and comments appear after import.</p>;
  if (board.format === 'gerber')
    return (
      <>
        <h3>Fabrication layers</h3>
        {board.layers.map((l) => (
          <div className="layer-row" key={l.name}>
            <code>{l.name}</code>
            <span>{layerNames[l.layer]}</span>
          </div>
        ))}
        <p className="muted">Import a KiCad board for component values, nets and comments.</p>
      </>
    );
  const relevant = pinScope === 'selected' && c ? pins.filter((p) => p.componentRef === selected) : pins;
  const changedPins = c
    ? diff.filter((d) => d.ref === c.ref && d.type === 'FIRMWARE_IMPACT' && d.field.startsWith('Pin '))
    : [];
  return (
    <>
      <input
        className="part-search"
        aria-label="Find part"
        placeholder="Find part, e.g. J1, U1, USB..."
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {query.trim() && (
        <div className="part-results">
          {board.components
            .filter((p) =>
              [p.ref, p.value, p.footprint].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
            )
            .map((p) => (
              <button
                key={p.ref}
                onClick={() => {
                  setQuery('');
                  onSelect(p.ref);
                }}
              >
                {p.ref} · {p.value}
              </button>
            ))}
        </div>
      )}
      {!c && <p>Click any part on the board to inspect, comment, or create a Jira task.</p>}
      {c && (
        <>
          <div className="part-title">
            <div className="component-label">
              <h2>{c.ref}</h2>
              <ComponentType reference={c.ref} />
            </div>
            <span>{c.value}</span>
          </div>
          <div className="actions">
            <button
              disabled={busy}
              onClick={() => createTask(c.ref, 'Review ' + c.ref + ' · ' + c.value + ' · ' + c.footprint)}
            >
              + Create Jira task
            </button>
            <button onClick={() => setComposing((v) => !v)}>+ Add comment</button>
          </div>
          {c && composing && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (await mutate('pin', { componentRef: c.ref, revision, note, severity })) {
                  setNote('');
                  setComposing(false);
                }
              }}
            >
              <label>
                Comment text
                <textarea
                  maxLength={1500}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder={'What needs review on ' + c.ref + '?'}
                />
              </label>
              <div className="actions">
                <select
                  aria-label="Comment severity"
                  value={severity}
                  onChange={(e) => setSeverity(e.target.value)}
                >
                  <option value="info">Info</option>
                  <option value="warning">Warning</option>
                  <option value="blocker">Blocker</option>
                </select>
                <button disabled={busy || !note.trim()} className="primary">
                  Post comment
                </button>
              </div>
            </form>
          )}
          <dl>
            <dt>Footprint</dt>
            <dd>{c.footprint}</dd>
            <dt>Position</dt>
            <dd>
              {c.x}, {c.y} mm · {c.layer}
            </dd>
            {c.part && (
              <>
                <dt>Part</dt>
                <dd>{c.part}</dd>
              </>
            )}
          </dl>
          {changedPins.length > 0 && (
            <div className="changed-pins">
              <h3>Changed pins</h3>
              {changedPins.map((d) => (
                <div className="net" key={d.field}>
                  <span>{d.field}</span>
                  <code>
                    {d.before} → {d.after}
                  </code>
                </div>
              ))}
            </div>
          )}
          {c.pads.length > 0 && (
            <details className="pads-and-nets" key={revision + ':' + c.ref}>
              <summary>
                <span className="pins-closed">Show {c.pads.length} chip pins ▸</span>
                <span className="pins-open">Hide {c.pads.length} chip pins ▾</span>
              </summary>
              {c.pads.map((p, i) => (
                <div className="net" key={i}>
                  <span>Pin {p.pin || '—'}</span>
                  <code>
                    {p.net || 'Unconnected'} {p.function}
                  </code>
                </div>
              ))}
            </details>
          )}
          <details>
            <summary>
              Linked issues <b>{health?.byRef?.[c.ref]?.keys.length ?? '…'}</b>
            </summary>
            <Links health={health} filterRef={c.ref} />
          </details>
        </>
      )}
      <h3>
        Comments <b>{relevant.length}</b>
      </h3>
      <div className="pin-scope">
        <button aria-pressed={pinScope === 'all' || !c} onClick={() => setPinScope('all')}>
          All comments
        </button>
        <button
          disabled={!c}
          aria-pressed={!!c && pinScope === 'selected'}
          onClick={() => setPinScope('selected')}
        >
          This component
        </button>
      </div>
      {!relevant.length && (
        <p className="muted">
          {c && pinScope === 'selected' ? 'No comments on ' + c.ref + '.' : 'No comments yet.'}
        </p>
      )}
      {relevant.map((p) => (
        <article className="pin" key={p.number}>
          <div className="section-head">
            <button className="ref" onClick={() => onSelect(p.componentRef)}>
              #{p.number} · {p.componentRef}
            </button>
            <span className={'status ' + (p.resolved ? 'done' : p.severity)}>
              {p.resolved ? 'Resolved' : p.severity}
            </span>
          </div>
          <p onClick={() => onSelect(p.componentRef)}>
            {p.note} {p.origin === 'rovo' && <small className="badge">Rovo</small>}
          </p>
          <div className="actions">
            {p.task ? (
              <Ticket id={p.task} />
            ) : (
              !readOnly && (
                <button disabled={busy} onClick={() => mutate('task', { number: p.number })}>
                  Create task
                </button>
              )
            )}
            {!readOnly && !p.resolved && (
              <button
                className="quiet"
                disabled={busy}
                onClick={() => mutate('resolve', { number: p.number })}
              >
                Resolve
              </button>
            )}
          </div>
        </article>
      ))}
    </>
  );
}
function Review({ issueKey, readOnly = false, onHubRefresh, initialRef, startImport = false }) {
  const [data, setData] = useState(null),
    [live, setLive] = useState(null),
    [mode, setMode] = useState('b'),
    [layers, setLayers] = useState(toggles),
    [selected, setSelected] = useState(''),
    [tab, setTab] = useState('inspect');
  const [importing, setImporting] = useState(startImport),
    [busy, setBusy] = useState(''),
    [error, setError] = useState(''),
    [notice, setNotice] = useState('');
  const [reload, setReload] = useState(0),
    panelRequest = useRef(0),
    generation = useRef(0),
    lock = useRef(false);
  const accept = useCallback((result) => {
    setData(result);
    setTab(result.boards?.a && result.boards?.b ? 'diff' : 'inspect');
    if (result.boards)
      setMode((m) =>
        result.boards[m] || (m === 'overlay' && result.boards.a && result.boards.b)
          ? m
          : result.boards.b
            ? 'b'
            : result.boards.a
              ? 'a'
              : 'art',
      );
  }, []);
  useEffect(() => {
    let alive = true;
    const request = ++panelRequest.current;
    call('panel', { issueKey })
      .then((r) => {
        if (alive && request === panelRequest.current) accept(r);
      })
      .catch((e) => {
        if (alive) setError(e.message);
      });
    return () => {
      alive = false;
    };
  }, [issueKey, reload, accept]);
  const refresh = useCallback(async () => {
    const id = ++generation.current;
    const state = await call('live', { issueKey });
    if (id === generation.current) setLive(state);
  }, [issueKey]);
  useEffect(() => {
    if (!data?.boards) return;
    let alive = true;
    const update = () => {
      if (alive && document.visibilityState !== 'hidden')
        refresh().catch((e) => {
          if (alive) setError(e.message);
        });
    };
    update();
    const timer = setInterval(update, 30000);
    window.addEventListener('focus', update);
    return () => {
      alive = false;
      generation.current++;
      clearInterval(timer);
      window.removeEventListener('focus', update);
    };
  }, [data, refresh]);
  useEffect(() => {
    if (!data?.boards) return;
    let alive = true,
      pending = false;
    const timer = setInterval(async () => {
      if (pending || lock.current || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const pins = await call('pins', { issueKey });
        if (alive) setLive((v) => ({ ...v, pins }));
      } catch (e) {
        if (alive) setError(e.message);
      } finally {
        pending = false;
      }
    }, 5000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [data, issueKey]);
  async function mutate(name, input = {}) {
    if (lock.current) return false;
    lock.current = true;
    setBusy(name);
    setError('');
    setNotice('');
    try {
      const result =
        name === 'upload'
          ? await uploadHardware(input, (name, args) => call(name, { ...args, issueKey }), setBusy)
          : await call(name, { ...input, issueKey });
      if (['import', 'sample', 'upload', 'importFromConfluence', 'clear-review'].includes(name)) {
        panelRequest.current++;
        generation.current++;
        setLive(null);
        accept(result);
        onHubRefresh?.();
        setSelected('');
        if (name === 'upload')
          setMode(
            input.every((f) => !f.name.toLowerCase().endsWith('.kicad_pcb'))
              ? 'art'
              : result.boards.b
                ? 'b'
                : 'a',
          );
        setImporting(false);
        setNotice(name === 'clear-review' ? 'Review cleared.' : 'Hardware loaded.');
      } else {
        setNotice(
          name === 'task'
            ? 'Created or linked ' + result.key
            : name === 'pin'
              ? 'Comment #' + result.number + ' added.'
              : 'Comment resolved.',
        );
        await refresh();
        onHubRefresh?.();
      }
      return true;
    } catch (e) {
      setError(e.message);
      return false;
    } finally {
      lock.current = false;
      setBusy('');
    }
  }
  const [fabricationSlot,setFabricationSlot] = useState("b");
  const boards = data?.boards || {},
    semanticSlot = boards[fabricationSlot] ? fabricationSlot : boards.b ? 'b' : 'a',
    binding = data?.fabrication,
    hasArtwork = boards.art && ((!boards.a && !boards.b) || (binding && binding.boardId === data.boardId && binding.artifact === data.ids?.art && binding.revision === data.ids?.[semanticSlot])),
    board = mode === 'overlay' ? boards.b : mode === 'art' && !hasArtwork ? null : boards[mode];
  const sourceHealth = live?.health;
  const boardRefs = new Set(board?.components.map((c) => c.ref));
  const health = sourceHealth && {
    ...sourceHealth,
    linked:
      board?.format === 'kicad'
        ? sourceHealth.linked.filter(
            (ticket) => !ticket.refs.length || ticket.refs.some((ref) => boardRefs.has(ref)),
          )
        : [],
  };
  const visibleStatuses = new Set(health?.linked.map((ticket) => ticket.state));
  const pins = mode === 'art' ? [] : (live?.pins || data?.pins || []).filter(p=>p.revisionId && p.revisionId === data?.ids?.[mode === 'overlay' ? 'b' : mode]),
    diff = mode === 'art' ? [] : data?.diff || [];
  const [focus, setFocus] = useState(null);
  const [investigation,setInvestigation] = useState(null);
  useEffect(()=>{
    if (!data?.boards) return;
    let active=true;
    call('release-context',{issueKey}).then(report=>{if(active)setInvestigation(report);})
      .catch(()=>{if(active)setInvestigation(null);});
    return ()=>{active=false;};
  },[data,issueKey]);
  useEffect(()=>{if(data?.boards && initialRef) pick(initialRef);},[data,initialRef]);
  const [toast, setToast] = useState(null);
  useEffect(() => {
    if (toast) {
      const id = setTimeout(() => setToast(null), toast.manual ? 30000 : 4500);
      return () => clearTimeout(id);
    }
  }, [toast]);
  async function askRovo() {
    const prompt =
      'Review ' +
      issueKey +
      ' (' +
      board.name +
      '). ' +
      (boards.a && boards.b
        ? 'Summarize mechanical, procurement and firmware changes. '
        : 'Check linked Jira work. ') +
      'Flag the highest-risk component and cite the evidence.';
    try { await rovo.open({type:'forge',agentKey:'gerberlens-eco-agent',agentName:'GerberLens ECO Coordinator',prompt}); return; } catch { /* Unsupported bridge surfaces use the clipboard fallback. */ }
    try {
      await navigator.clipboard.writeText(prompt);
      setToast({ text: 'Copied — open Ask Rovo (top-right) → GerberLens ECO Coordinator and paste.' });
    } catch {
      const input = document.createElement('textarea');
      input.value = prompt;
      document.body.appendChild(input);
      input.select();
      let copied = false;
      try {
        copied = document.execCommand('copy');
      } finally {
        input.remove();
      }
      setToast(
        copied
          ? { text: 'Copied — open Ask Rovo (top-right) → GerberLens ECO Coordinator and paste.' }
          : { text: prompt, manual: true },
      );
    }
  }
  function createTask(ref, description) {
    return mutate('task', { componentRef: ref, summary: 'Review ' + ref + ' on ' + issueKey, description });
  }
  function pick(ref) {
    setFocus({ ref });
    if (!ref) {
      setSelected('');
      return;
    }
    if (ref === 'BOARD') {
      setMode('overlay');
      return;
    }
    if (!board?.components.some((c) => c.ref === ref))
      setMode(boards.b?.components.some((c) => c.ref === ref) ? 'b' : 'a');
    setSelected(ref);
    setTab('inspect');
  }
  const openImport = () => {
    setError('');
    setImporting(true);
    setReload((n) => n + 1);
  };
  const refreshAll = () => {
    setError('');
    setReload((n) => n + 1);
    onHubRefresh?.();
  };
  return (
    <div className="review-shell">
      <header className="board-toolbar">
        <img src="./icon.svg" alt="" />{' '}
        <div className="board-title">
          {readOnly && <div className="eyebrow">{issueKey}</div>}
          <h1>{board?.name.replace(/\.(kicad_pcb|zip|gbr|g[bt][lo]|gko)$/i, '') || 'Board review'}</h1>
          {board && (
            <p>
              {+(board.bounds[2] - board.bounds[0]).toFixed(2)} ×{' '}
              {+(board.bounds[3] - board.bounds[1]).toFixed(2)} mm <i />{' '}
              {board.format === 'gerber'
                ? board.layers.length + ' fabrication layers'
                : board.components.length + ' parts'}
            </p>
          )}
          {[...new Map((data?.library || []).map((f) => [f.pageId, f])).values()].map((f) => (
            <button
              key={f.pageId}
              title={f.pageTitle}
              className="ticket source-link"
              onClick={() => router.open(f.pageUrl)}
            >
              Confluence ↗
            </button>
          ))}
        </div>
        {data?.boards && (
          <div className="view-strip" aria-label="Board views">
            {[
              ['a', 'Rev A'],
              ['b', 'Rev B'],
              ['overlay', 'Diff'],
              ['art', 'Gerber'],
            ]
              .filter(([k]) => (k === 'overlay' ? boards.a && boards.b : k === 'art' || boards[k]))
              .map(([k, label]) => (
                <button aria-pressed={mode === k} key={k} onClick={() => {setMode(k);setSelected("");setFocus(null);if(k!=="art")setFabricationSlot(k==="overlay"?"b":k);}}>
                  {label}
                </button>
              ))}
          </div>
        )}
        <button disabled={!board} onClick={askRovo}>
          Ask Rovo
        </button>
        <button aria-label="Refresh" onClick={refreshAll}>
          ↻
        </button>
        <button className="primary" disabled={!data || !!busy} onClick={openImport}>
          Import
        </button>
      </header>
      {toast && (
        <div className="board-toast" role="status">
          {toast.manual ? (
            <textarea readOnly value={toast.text} onFocus={(e) => e.target.select()} />
          ) : (
            toast.text
          )}
        </div>
      )}
      {error && !importing && (
        <div role="alert" className="notice error">
          {error} <button onClick={refreshAll}>Retry</button>
        </div>
      )}
      {busy && !importing && (
        <div className="notice" role="status">
          {busy === 'sample'
            ? 'Attaching and parsing sample hardware…'
            : busy.length > 10
              ? busy
              : 'Saving changes…'}
        </div>
      )}
      {notice && !busy && (
        <div className="notice" role="status">
          {notice}
        </div>
      )}
      {data?.stale && (
        <div className="notice error">
          A source is unavailable. Open Import to choose accessible hardware.
        </div>
      )}
      {importing && data && (
        <ImportDrawer
          data={data}
          close={() => setImporting(false)}
          call={(name, args) => call(name, { ...args, issueKey })}
          onApply={mutate}
          busy={busy}
          error={error}
        />
      )}
      {!data ? (
        <p className="loading">Opening {issueKey}…</p>
      ) : !data.boards ? (
        <section className="stage empty-stage">
          <img src="./icon.svg" alt="" />
          <h2>No hardware loaded</h2>
          <p>Open Import to choose KiCad revisions or fabrication layers.</p>
        </section>
      ) : (
        <div className={"review-grid"+(mode==="art"?" fabrication-view":"")}>
          <section className="workbench">
            {mode === "art" && !board ? <section className="empty-stage"><h2>No fabrication files associated with this revision.</h2><p>Choose the correct layers and their revision in Import.</p><button onClick={openImport}>Associate fabrication files</button></section> : <Board
              focus={focus}
              board={board}
              old={mode === 'overlay' ? boards.a : null}
              diff={diff}
              selected={selected}
              toggles={layers}
              health={health}
              pins={pins}
              onSelect={pick}
            />}
            {board && (
              <>
                <div className="layerbar">
                  {Object.entries(layerNames)
                    .filter(([k]) =>
                      board.format === 'gerber'
                        ? board.layers.some((l) => l.layer === k)
                        : !['Mask', 'Drill', 'In.Cu'].includes(k),
                    )
                    .map(([k, label]) => (
                      <label key={k}>
                        <input
                          type="checkbox"
                          checked={layers[k]}
                          onChange={() => setLayers({ ...layers, [k]: !layers[k] })}
                        />
                        {label}
                      </label>
                    ))}
                </div>
                {mode === 'overlay' && (
                  <div className="legend diff-legend" aria-label="Diff legend">
                    {[
                      ['added', 'Added'],
                      ['modified', 'Modified (Net/Value)'],
                      ['moved', 'Moved'],
                      ['removed', 'Removed'],
                    ].map(([key, label]) => (
                      <span key={key}>
                        <i className={key} />
                        {label}
                      </span>
                    ))}
                  </div>
                )}
                {layers.health && visibleStatuses.size > 0 && (
                  <div className="legend" aria-label="Jira status">
                    <strong>Jira status</strong>
                    {Object.entries(stateName)
                      .filter(([state]) => visibleStatuses.has(state))
                      .map(([k, label]) => (
                        <span key={k}>
                          <i className={k} />
                          {label}
                        </span>
                      ))}
                  </div>
                )}
                {board.warnings.length > 0 && (
                  <details className="parser-notes">
                    <summary>Parser notes ({board.warnings.length})</summary>
                    {board.warnings.map((w) => (
                      <small className="canvas-note" key={w}>
                        {w}
                      </small>
                    ))}
                  </details>
                )}
              </>
            )}
          </section>
          {mode !== "art" && <aside>
            <div className="tabs">
              {[
                ['inspect', 'Inspector & Comments'],
                ['diff', 'Rev A → B Diff'],
                ['links', 'Linked Jira Issues'],
              ].map(([k, label]) => (
                <button key={k} aria-pressed={k === tab} onClick={() => setTab(k)}>
                  {label}
                </button>
              ))}
            </div>
            <div className="side-content">
              {tab === 'inspect' && investigation?.findings.filter(f=>f.contract.ref===selected).map(f=>
                <p key={f.contract.id}><strong>{f.status}</strong> <Ticket id={f.contract.id}/> {f.next}</p>)}
              {tab === 'inspect' ? (
                <Inspector
                  board={board}
                  selected={selected}
                  onSelect={pick}
                  health={health}
                  diff={diff}
                  pins={pins}
                  mutate={mutate}
                  busy={!!busy}
                  readOnly={false}
                  createTask={createTask}
                  revision={mode === 'overlay' ? 'b' : mode}
                />
              ) : tab === 'diff' ? (
                <Diff
                  createTask={createTask}
                  busy={!!busy}
                  changes={diff}
                  comparable={boards.a && boards.b}
                  onSelect={pick}
                />
              ) : (
                <Links health={board ? health : { linked: [] }} />
              )}
            </div>
          </aside>}
        </div>
      )}
    </div>
  );
}
function ReleaseOverview({issueKey,onInspect,onImport}) {
  const [teams,setTeams] = useState('');
  const [report,setReport] = useState(null), [error,setError] = useState('');
  useEffect(() => {
    let active = true;
    call('release-context',{issueKey}).then(r => {if(active) setReport(r);})
      .catch(e => {if(active) setError(e.message);});
    return () => {active = false;};
  },[issueKey]);
  if (!report) return <section className="release-overview"><h2>{error ? 'Set up release assessment' : 'Opening release assessment'}</h2><p role="status">{error || 'Retrieving revision and requirement evidence...'}</p>{error && <>{error.startsWith('Register') && <button className="primary" onClick={async()=>{try {setReport(await call('register-revisions',{issueKey}));setError('');}catch(e){setError(e.message);}}}>Register existing revisions</button>} <button onClick={onImport}>Import hardware</button></>}</section>;
  return <section className="release-overview"><h2>{report.state}</h2><p>{report.reason}</p>
    <div className="readiness-counts">{[['Confirmed conflicts', report.findings.filter(f=>f.status==='Confirmed conflict').length],['Stale verifications',report.findings.filter(f=>f.stale).length],['Missing evidence',report.findings.filter(f=>f.status==='Insufficient evidence').length],['Applicable reviews',report.findings.filter(f=>['Verified','Unaffected'].includes(f.status)).length]].map(([label,n])=><div key={label}><span>{label}</span><strong>{n}</strong></div>)}</div><p>Revision <code>{report.current.slice(0,12)}</code> &middot; {report.changes.length} changes &middot; {report.findings.filter(f=>f.stale).length} stale verifications</p>
    {error && <p role="alert">{error}</p>}
    {report.findings.map(f=><article key={f.contract.id}><strong>{f.status} &middot; {f.contract.ref}</strong>
      <button onClick={()=>onInspect(f.contract.ref)}>Inspect {f.contract.ref}</button><p><Ticket id={f.contract.id}/> {f.contract.requirement} &middot; {f.contract.owner || 'Owner unspecified'}</p>
      {f.contract.document && <button onClick={()=>router.open("/wiki/pages/viewpage.action?pageId="+f.contract.document.id)}>{f.contract.document.title} (v{f.contract.document.version})</button>}
      <p>Observed {JSON.stringify(f.before)} &rarr; {JSON.stringify(f.after)} &middot; Expected {JSON.stringify(f.contract.expected)} {f.contract.tolerance != null && '+/- '+f.contract.tolerance+' mm'}</p>
      <p>{f.next} {f.previous && 'Prior evidence: '+f.previous.reference} {f.currentRecord && 'Current evidence: '+f.currentRecord.reference}</p>
      {report.submissions?.filter(s=>s.contract===f.contract.id).map(s=><p key={s.reference+s.submittedAt}>Pending human review: {s.observation} ({s.reference})</p>)}
      <details><summary>Record verification evidence</summary><form onSubmit={async e=>{
        e.preventDefault(); const data=new FormData(e.currentTarget);
        try {setReport(await call('verify-interface',{issueKey,contract:f.contract.id,version:f.contract.version,
          revision:data.get('revision'),reference:data.get('reference'),confirmed:true}));setError('');} catch(err){setError(err.message);}
      }}><select name="revision" aria-label="Verified revision"><option value={report.current}>Current revision</option>
      {report.baseline && <option value={report.baseline}>Baseline revision</option>}</select>
      <input required name="reference" placeholder="Test report or evidence reference"/><button>Confirm verification passed</button></form></details>
    </article>)}
    {!report.findings.length && <p>No structured requirements found on visible linked Jira work.</p>}
    <p>{report.uncovered.length} changes lack a matching contract. Context from {report.contextSource}.</p><button onClick={async()=>{try {const r=await call("reviewer-teams",{issueKey});setTeams(r.count+" visible memberships"+(r.more?" (more available)":""));} catch(e){setTeams(e.message);}}}>Check my Teamwork Graph memberships</button> <span role="status">{teams}</span></section>;
}
function Hub({ projectKey }) {
  const [viewer,setViewer] = useState(false), [target,setTarget] = useState(null);
  const [data, setData] = useState(null),
    [selected, setSelected] = useState(''),
    [error, setError] = useState(''),
    [tick, setTick] = useState(0);
  const refresh = () => setTick((n) => n + 1);
  useEffect(() => {
    let alive = true;
    const update = () =>
      call('hub')
        .then((r) => {
          if (alive) {
            setData(r);
            setError('');
            setSelected((k) => (r.boards.some((b) => b.issueKey === k) ? k : r.boards[0]?.issueKey || ''));
          }
        })
        .catch((e) => {
          if (alive) setError(e.message);
        });
    update();
    const timer = setInterval(() => {
      if (document.visibilityState !== 'hidden') update();
    }, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [tick]);
  const [importNow,setImportNow] = useState(false);
  const sum = (k) => data?.boards.reduce((s, b) => s + b[k], 0) ?? '…';
  return (
    <main className="hub-workspace">
      {error && (
        <div className="notice error" role="alert">
          {error}
        </div>
      )}
      {data?.boards.length > 0 ? (
        <>
          <div className="hub-switch">
            <label>
              Review board{' '}
              <select value={selected} onChange={(e) => {setSelected(e.target.value);setTarget(null);setViewer(false);setImportNow(false)}}>
                {data.boards.map((b) => (
                  <option key={b.issueKey} value={b.issueKey}>
                    {b.issueKey} · {b.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <nav className="command-nav"><button aria-pressed={!viewer} onClick={()=>setViewer(false)}>Overview</button><button aria-pressed={viewer} onClick={()=>{setImportNow(false);setViewer(true)}}>Board workspace</button></nav>
          {viewer ? <Review key={selected} initialRef={target} startImport={importNow} issueKey={selected} readOnly onHubRefresh={refresh} /> : <ReleaseOverview key={selected+tick} issueKey={selected} onImport={()=>{setImportNow(true);setViewer(true)}} onInspect={ref=>{setTarget(ref);setViewer(true);}}/>}
        </>
      ) : (
        <p className="loading">
          {data
            ? 'Open a Jira issue and import hardware in GerberLens PCB Review to add a board to this project.'
            : 'Reading project boards…'}
        </p>
      )}
    </main>
  );
}
function IssueCard({issueKey}) {
  const [info,setInfo] = useState(null), [error,setError]=useState('');
  useEffect(()=>{let active=true;call('issue-card',{issueKey}).then(r=>{if(active)setInfo(r)}).catch(e=>{if(active)setError(e.message)});return ()=>{active=false};},[issueKey]);
  const open=async(importing)=>{try{await new Modal({resource:'main',size:'xlarge',context:{workspace:true,importing,boardKey:info?.boardKey || issueKey},onClose:()=>call('issue-card',{issueKey}).then(setInfo).catch(e=>setError(e.message))}).open()}catch(e){setError(e.message)}};
  return <section className="issue-card"><strong>{info?.name || issueKey}</strong><p role="status">{error || (info ? info.message : 'Reading hardware context…')}</p><button className="primary" onClick={()=>open(!info?.name)}>{info?.name ? 'Open board workspace' : 'Import hardware'}</button> {info?.choices?.length>0 && <select aria-label="Associated board" value={info.boardKey || ''} onChange={e=>setInfo({...info,boardKey:e.target.value,name:e.target.value})}><option value="">Select board</option>{info.choices.map(k=><option key={k}>{k}</option>)}</select>}<small>GerberLens · V3.1</small></section>;
}
function App() {
  const [ctx, setCtx] = useState(null),
    [error, setError] = useState('');
  useEffect(() => {
    view
      .getContext()
      .then(setCtx)
      .catch((e) => setError(e.message));
  }, []);
  if (error)
    return (
      <div role="alert" className="notice error">
        {error}
      </div>
    );
  if (!ctx) return <p className="loading">Connecting to Jira…</p>;
  return ctx.extension.issue ? (
    ctx.extension.modal?.workspace ? <Review issueKey={ctx.extension.modal.boardKey || ctx.extension.issue.key} startImport={ctx.extension.modal.importing} /> : <IssueCard issueKey={ctx.extension.issue.key} />
  ) : (
    <Hub projectKey={ctx.extension.project.key} />
  );
}
createRoot(document.getElementById('root')).render(<App />);
