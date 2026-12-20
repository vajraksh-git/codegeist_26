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
              null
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
    [mode, setMode] = useState('overlay'),
    [layers, setLayers] = useState(toggles),
    [selected, setSelected] = useState('');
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
    setSelected('');
    if (result.boards)
      setMode((m) =>
        result.boards[m] || (m === 'overlay' && result.boards.a && result.boards.b)
          ? m
          : result.boards.b
            ? (result.boards.a ? 'overlay' : 'b')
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
    const expectedComparison = data?.boardId ? {boardId:data.boardId,a:data.ids?.a || null,b:data.ids?.b || null}:undefined;
    const state = await call('live', { issueKey,expectedComparison });
    if (id !== generation.current) return;
    if (state.changed) {setLive(null);setReload(n=>n+1);return;}
    setLive(state);
  }, [issueKey,data]);
  useEffect(() => {
    if (!data?.boards) return;
    refresh().catch(e=>setError(e.message));
    return ()=>{generation.current++;};
  }, [data,refresh]);
  useEffect(()=>{
    if(!notice)return;
    const timer=setTimeout(()=>setNotice(''),4500);
    return ()=>clearTimeout(timer);
  },[notice]);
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
          : await call(name, { ...input, issueKey, expectedComparison: data?.boardId ? {boardId:data.boardId,a:data.ids?.a || null,b:data.ids?.b || null}:undefined });
      if (['import', 'sample', 'upload', 'importFromConfluence', 'clear-review'].includes(name)) {
        panelRequest.current++;
        generation.current++;
        setLive(null);
        accept(result);

        setSelected('');
        if (name === 'upload')
          setMode(
            input.every((f) => !f.name.toLowerCase().endsWith('.kicad_pcb'))
              ? 'art'
              : result.boards.b
                ? (result.boards.a ? 'overlay' : 'b')
                : 'a',
          );
        setImporting(false);
        setNotice(name === 'clear-review' ? 'Review cleared.' : 'Hardware loaded.');
      } else {
        setNotice(
          name === 'create-review-tasks' ? 'Review tasks created or linked.' : name === 'task'
            ? 'Created or linked ' + result.key
            : name === 'pin'
              ? 'Comment #' + result.number + ' added.'
              : 'Comment resolved.',
        );
        await refresh();

      }
      return true;
    } catch (e) {
      setError(e.message);
      if(name==='create-review-tasks') await refresh().catch(()=>{});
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
  const [taskDialog,setTaskDialog] = useState(false);
  const [reviewSection,setReviewSection]=useState('changes');
  const groups=[...new Set(diff.map(c=>c.type))];
  const tasks=live?.reviewTasks || [];
  const missingGroups=groups.filter(g=>!tasks.some(t=>t.department===g));
  const done=tasks.filter(t=>t.done && groups.includes(t.department)).length;
  const [departments,setDepartments] = useState([]);
  const [team,setTeam] = useState('All');
  const [detailsOpen,setDetailsOpen] = useState(false);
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
      'Explain suggested review activities and cite exact evidence. Identify remaining Jira work.';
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
    setDetailsOpen(true);
    setReviewSection('changes');
  }
  const openImport = () => {
    setError('');
    setImporting(true);
  };
  const refreshAll = () => {
    setError('');
    if(data?.boards) refresh().catch(e=>setError(e.message));else setReload(n=>n+1);
  };
  return (
    <div className="review-shell polished-review">
      <header className="board-toolbar">
        <img src="./icon.svg" alt="" />{' '}
        <div className="board-title">
          <div className="eyebrow">{issueKey}</div>
          <h1>{friendlyName((boards.b || boards.a || board)?.name) || 'Board review'}</h1>
          {board && (
            <p>
              {boards.a && boards.b && revisionLabel(boards.a.name)+' → '+revisionLabel(boards.b.name)+' · '}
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
          <select className="view-strip" aria-label="Board views" value={mode} onChange={e=>{const k=e.target.value;setMode(k);setSelected("");setFocus(null);if(k!=="art")setFabricationSlot(k==="overlay"?"b":k);}}>
            {[
              ['a', 'Rev A'],
              ['b', 'Rev B'],
              ['overlay', 'Diff'],
              ['art', 'Gerber'],
            ]
              .filter(([k]) => (k === 'overlay' ? boards.a && boards.b : k === 'art' || boards[k]))
              .map(([k, label]) => (
                <option key={k} value={k}>{label}</option>
              ))}
          </select>
        )}
        <button disabled={!board} onClick={askRovo}>
          Ask Rovo
        </button>
        <button aria-label="Refresh" title="Refresh review status and comments" onClick={refreshAll}>
          Refresh
        </button>
        <button className="primary" disabled={!data || !!busy} onClick={openImport}>
          Import
        </button>
      </header>
      {data?.boards && mode!=='art' && <section className="review-progress" aria-label="Review summary">
        <div><span>Changes</span><strong>{diff.length}</strong></div>
        <div><span>Affected teams</span><strong>{groups.length}</strong></div>
        <div><span>Reviews complete</span><strong>{done}/{groups.length}</strong></div>
        <span className="review-status">{live ? reviewStatus(tasks,diff.length,groups):'Loading review status'}</span>
        {groups.length>0 && <progress value={done} max={groups.length}/>}
      </section>}
      {data?.boards && <details className="revision-provenance"><summary>Revision details</summary><p>{boards.a?.name} {data.ids?.a}</p><p>{boards.b?.name} {data.ids?.b}</p></details>}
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
        <div className="board-toast" role="status">
          {notice} <button aria-label="Dismiss notification" onClick={()=>setNotice('')}>×</button>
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
          <p>Import baseline and candidate hardware to compare revisions.</p><button disabled={!!busy} className="primary" onClick={()=>mutate("sample")}>Use sample boards</button>
        </section>
      ) : (
        <div className={"review-grid"+(mode==="art"?" fabrication-view":"")}>
          <section className="workbench"><h2>Board comparison</h2>
            {mode === "art" && !board ? <section className="empty-stage"><h2>No fabrication files associated with this revision.</h2><p>Choose the correct layers and their revision in Import.</p><button onClick={openImport}>Associate fabrication files</button></section> : <Board
              focus={focus}
              board={board}
              revisionKey={mode+':'+JSON.stringify(data.ids)}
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
                <details className="layer-options"><summary>Layers</summary><div className="layerbar">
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
                </div></details>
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
          {mode !== "art" && <aside className="change-work">
            <div className="review-summary">
              <div className="review-tabs"><button aria-pressed={reviewSection==='changes'} onClick={()=>setReviewSection('changes')}>Changes ({diff.length})</button><button aria-pressed={reviewSection==='tasks'} onClick={()=>setReviewSection('tasks')}>Review tasks ({tasks.length})</button></div>
              {missingGroups.length>0 && <button className="primary" disabled={!live || !data.boardId || !!busy} onClick={()=>{setDepartments(missingGroups);setTaskDialog(true)}}>{tasks.length?'Create missing tasks':'Create review tasks'}</button>}
            </div>
            {!data.boardId && <button onClick={async()=>{try{await call('register-revisions',{issueKey});refreshAll()}catch(e){setError(e.message)}}}>Register existing revisions</button>}
            {reviewSection==='changes' && <select aria-label="Filter departments" value={team} onChange={e=>setTeam(e.target.value)}>
              {['All','Firmware','Mechanical','Procurement'].map(t=><option key={t} value={t}>{t==='All'?'All departments':t} ({diff.filter(c=>t==='All'||c.type.startsWith(t.toUpperCase())).length})</option>)}
            </select>}
            <div className="side-content">
              {reviewSection==='changes' && diff.filter(c=>team==='All'||c.type.startsWith(team.toUpperCase())).map((c,i)=><button key={c.ref+c.field+i} className={'finding-row '+(selected===c.ref?'chosen':'')} onClick={()=>pick(c.ref)}>
                <strong><i className={'change-dot '+c.kind}/>{c.ref} · {changeTitle(c)}</strong>
                <small>{c.type.replace('_IMPACT','').toLowerCase()}</small><span>{c.before} → <b>{c.after}</b></span>
                {live?.reviewTasks?.filter(t=>t.department===c.type).map(t=><small key={t.department}>{t.key || ''} {t.status}</small>)}
              </button>)}
              {!diff.length && <p>{boards.a && boards.b?'No supported changes detected.':'Import two KiCad revisions to compare changes.'}</p>}
              {reviewSection==='changes' && <details open={detailsOpen} onToggle={e=>setDetailsOpen(e.currentTarget.open)}><summary>Component details & comments</summary>
                <Inspector board={board} selected={selected} onSelect={pick} health={health} diff={diff} pins={pins} mutate={mutate} busy={!!busy} readOnly={false} createTask={createTask} revision={mode==='overlay'?'b':mode}/></details>}
              {reviewSection==='tasks' && <section>{groups.map(g=>{const t=tasks.find(r=>r.department===g),changes=diff.filter(c=>c.type===g);return <article className="department-task" key={g}><strong>{g.replace('_IMPACT','')}</strong><p>{[...new Set(changes.map(c=>c.ref))].join(', ')} · {changes.length} changes</p>{t?.key && <Ticket id={t.key}/>} <span>{t?.status || 'Awaiting task creation'}</span>{t?.assignee && <p>{t.assignee}</p>}</article>})}</section>}<details><summary>Related Jira work</summary><Links health={health}/></details>
            </div>
          </aside>}
          {taskDialog && <div className="task-preview" role="dialog" aria-label="Create review tasks"><h2>Create review tasks</h2><p>Choose suggested departments for this revision comparison.</p><p>{boards.a?.name} → {boards.b?.name}</p>
            {missingGroups.map(t=><label key={t}><input type="checkbox" checked={departments.includes(t)} onChange={e=>setDepartments(e.target.checked?[...departments,t]:departments.filter(x=>x!==t))}/>{t.replace('_IMPACT','')} · {diff.filter(c=>c.type===t).length} changes<ul>{diff.filter(c=>c.type===t).map(c=><li key={c.ref+c.field}>{c.ref} · {c.field} · {c.before} → {c.after}</li>)}</ul></label>)}
            {error && <p role='alert'>{error}</p>}<button disabled={!!busy} onClick={()=>setTaskDialog(false)}>Cancel</button><button className="primary" disabled={!departments.some(t=>missingGroups.includes(t)) || !!busy} onClick={async()=>{if(await mutate('create-review-tasks',{departments:departments.filter(t=>missingGroups.includes(t))}))setTaskDialog(false)}}>Create {departments.filter(t=>missingGroups.includes(t)).length} tasks</button></div>}
        </div>
      )}
    </div>
  );
}
function friendlyName(name='') {return name.replace(/\.(kicad_pcb|zip|gbr)$/i,'').replace(/[_ -]rev[_ -]*[a-z0-9]+$/i,'');}
function revisionLabel(name='') {const match=name.match(/rev[_ -]*([a-z0-9]+)(?=\.|$)/i);return match?'Rev '+match[1].toUpperCase():name.replace(/\.kicad_pcb$/i,'');}
function changeTitle(c) {
  if(c.kind==='added'||c.kind==='removed')return (componentCategory(c.ref)||'Component')+' '+c.kind;
  if(c.field.startsWith('Pin '))return c.field+' · Net changed';
  if(c.field.startsWith('Position'))return (componentCategory(c.ref)||'Component')+' moved · '+c.field.replace('Position · ','');
  return c.field+' changed';
}
function reviewStatus(tasks, flags, required) {
  if(tasks?.some(t=>t.status==='Unavailable')) return 'Review status unavailable';
  if (flags === 0) return 'No supported changes detected';
  if (!tasks?.length) return 'Not reviewed';
  return tasks.every(t=>t.done) && (!required || required.every(t=>tasks.some(w=>w.department===t))) ? 'Review tasks complete' : 'Review tasks open';
}
function Hub() {
  const [data,setData]=useState(null),[query,setQuery]=useState(''),[selected,setSelected]=useState(''),
    [adding,setAdding]=useState(false),[issue,setIssue]=useState(''),[issueQuery,setIssueQuery]=useState(''),[error,setError]=useState('');
  const [issueResults,setIssueResults]=useState([]);
  useEffect(()=>{if(!adding || !issueQuery.trim()){setIssueResults([]);return;}let active=true;const timer=setTimeout(()=>call('search-review-issues',{query:issueQuery}).then(r=>{if(active)setIssueResults(r)}).catch(e=>{if(active)setError(e.message)}),300);return ()=>{active=false;clearTimeout(timer)};},[adding,issueQuery]);
  const refresh=()=>call('hub',{compact:true}).then(r=>{setData(r);setError('')}).catch(e=>setError(e.message));
  useEffect(()=>{refresh();},[]);
  if(selected) return <main className="hardware-page"><button className="back-link" onClick={()=>{setSelected('');refresh();}}>← Hardware Reviews</button>
    <Review key={selected} issueKey={selected} startImport={adding} onHubRefresh={refresh}/></main>;
  return <main className="hardware-list">
    <header><button className="primary" onClick={()=>setAdding(v=>!v)}>+ New review</button></header>
    {error && <p role="alert">{error} <button onClick={refresh}>Retry</button></p>}
    {adding && <form onSubmit={e=>{e.preventDefault();setAdding(!data.boards.some(b=>b.issueKey===issue));setSelected(issue);}}>
      <label>Search Jira issues<input aria-label="Find Jira issue" value={issueQuery} onChange={e=>{setIssueQuery(e.target.value);setIssue('')}} placeholder="Issue key or summary"/></label>
      <div className="issue-picker">{issueResults.map(i=><button type="button" key={i.key} aria-pressed={issue===i.key} onClick={()=>setIssue(i.key)}>{i.key} · {i.summary}</button>)}</div>
      <button className="primary" disabled={!issue}>{data?.boards.some(b=>b.issueKey===issue)?'Open existing review':'Continue to import'}</button></form>}
    <input aria-label="Search hardware reviews" placeholder="Search boards or Jira issues" value={query} onChange={e=>setQuery(e.target.value)}/>
    {!data ? <p>Reading project reviews…</p> : data.boards.length===0 ? <p>Select New review and choose a Jira issue to import hardware or use sample boards.</p> :
      data.boards.filter(b=>(b.name+' '+b.issueKey+' '+b.summary).toLowerCase().includes(query.toLowerCase())).map(b=>
      <button className="review-row" key={b.issueKey} onClick={()=>{setAdding(false);setSelected(b.issueKey);}}>
        <img src="./icon.svg" alt=""/><span><strong>{friendlyName(b.name)}</strong>
        <small>{b.issueKey} · {b.summary} · {b.filenames?.map(revisionLabel).join(' → ') || 'Fabrication'} · {b.flags} changes</small>
        <span className="review-status">{reviewStatus(b.reviewTasks,b.flags,b.departments)}</span></span><span aria-hidden="true">›</span>
      </button>)}
  </main>;
}
function IssueCard({issueKey}) {
  const [info,setInfo] = useState(null), [error,setError]=useState('');
  useEffect(()=>{let active=true;call('issue-card',{issueKey}).then(r=>{if(active)setInfo(r)}).catch(e=>{if(active)setError(e.message)});return ()=>{active=false};},[issueKey]);
  const open=async(importing)=>{try{await new Modal({resource:'main',size:'xlarge',context:{workspace:true,importing,boardKey:info?.boardKey || issueKey},onClose:()=>call('issue-card',{issueKey}).then(setInfo).catch(e=>setError(e.message))}).open()}catch(e){setError(e.message)}};
  return <section className="issue-card"><strong>{info?.name || issueKey}</strong><p role="status">{error || (info ? info.message : 'Reading hardware context…')}</p><button className="primary" onClick={()=>open(!info?.name)}>{info?.name ? 'Open board workspace' : 'Import hardware'}</button> {info?.choices?.length>0 && <select aria-label="Associated board" value={info.boardKey || ''} onChange={e=>setInfo({...info,boardKey:e.target.value,name:e.target.value})}><option value="">Select board</option>{info.choices.map(k=><option key={k}>{k}</option>)}</select>}</section>;
}
function App() {
  useEffect(()=>{view.theme?.enable().catch(()=>{});},[]);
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
