import React, { useEffect, useRef, useState } from 'react';
import { ACCEPT, PCB_FILE } from '../../../src/pcb/uploads.mjs';
import { fileLabel } from '../../../src/pcb/layers.mjs';

function FileChoices({ files, current, library, kind, pageId, onApply, busy, newBoard=false }) {
  const [active] = useState(() => ({ ...current }));
  const existing = newBoard?[]:[active.art || []].flat();
  const scope = kind === 'Jira' ? (id) => !id.startsWith('cf:') : (id) => id.startsWith('cf:' + pageId + ':');
  const inScope = existing.filter(scope),
    elsewhere = existing.filter((id) => !scope(id));
  const currentFile = (id) => [...files, ...library].find((f) => f.id === id);
  // A previous release may still be selected when the page has published newer attachment versions.
  const choices = [
    ...new Map(
      [...files, ...library.filter((f) => [active.a, active.b].includes(f.id))].map((f) => [f.id, f]),
    ).values(),
  ];
  const boards = choices.filter((f) => PCB_FILE.test(f.name));
  const artwork = files.filter((f) => !PCB_FILE.test(f.name));
  const [slots, setSlots] = useState({ a: newBoard?'':active.a || '', b: newBoard?'':active.b || '' });
  const [artworkSlot,setArtworkSlot] = useState('');
  const [confirmPair,setConfirmPair] = useState(false);
  const oldIds = new Set(inScope.map((id) => currentFile(id)?.attachmentId || id));
  const [selected, setSelected] = useState(
    artwork.filter((f) => oldIds.has(f.attachmentId || f.id)).map((f) => f.id),
  );
  if (!files.length)
    return (
      <p className="muted">
        {kind === 'Jira'
          ? 'No hardware files attached to this issue.'
          : 'No hardware attachments on this page.'}
      </p>
    );
  const all = artwork.length > 0 && artwork.every((f) => selected.includes(f.id));
  const apply = () => {
    if (kind === 'Jira')
      return onApply('import', { expectedSelection: active, artworkSlot, confirmPair,confirmSameBoard:confirmPair,newBoard,...slots, art: [...elsewhere, ...selected] });
    const input = { pageId, artworkSlot, confirmPair,confirmSameBoard:confirmPair,newBoard, expectedSelection: active, gerberAttachmentIds: selected };
    for (const [slot, key] of [
      ['a', 'revAAttachmentId'],
      ['b', 'revBAttachmentId'],
    ]) {
      if (newBoard || slots[slot] !== (active[slot] || '')) input[key] = slots[slot] || '';
    }
    return onApply('importFromConfluence', input);
  };
  return (
    <>
      <p className="muted">KiCad revisions compare parts and nets. Gerbers show fabrication layers.</p>
      {boards.length > 0 && (
        <div className="revision-pair">
          {['a', 'b'].map((slot) => (
            <label key={slot}>
              {slot==='a'?'Baseline revision (.kicad_pcb)':'Candidate revision (.kicad_pcb)'}
              <select
                aria-label={slot==='a'?'Baseline revision (.kicad_pcb)':'Candidate revision (.kicad_pcb)'}
                value={slots[slot]}
                onChange={(e) => setSlots({ ...slots, [slot]: e.target.value })}
              >
                <option value="">No revision</option>
                {boards
                  .filter((f) => scope(f.id) || f.id === active[slot])
                  .map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                      {f.pageId ? ' · v' + f.version : ''}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
      )}
      {artwork.length > 0 && (
        <fieldset className="artwork-chips">
          <legend>Fabrication layers</legend>
          <label className="select-gerbers">
            <input
              type="checkbox"
              checked={all}
              onChange={() => setSelected(all ? [] : artwork.map((f) => f.id))}
            />
            Select all Gerbers
          </label>
          <div>
            {artwork.map((f) => (
              <label key={f.id} className="file-chip">
                <input
                  type="checkbox"
                  checked={selected.includes(f.id)}
                  onChange={(e) =>
                    setSelected(e.target.checked ? [...selected, f.id] : selected.filter((id) => id !== f.id))
                  }
                />
                <span>
                  {f.name}
                  <small>{fileLabel(f.name)}</small>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {selected.length > 0 && (slots.a || slots.b) && <label>Fabrication source belongs to
        <select value={artworkSlot} onChange={e=>setArtworkSlot(e.target.value)}>
          <option value="">Keep existing association</option>
          {['a','b'].filter(slot=>slots[slot]).map(slot=><option key={slot} value={slot}>Rev {slot.toUpperCase()} · {currentFile(slots[slot])?.name || slots[slot]}</option>)}
        </select></label>}
      {(slots.a || slots.b) && <label><input type="checkbox" checked={confirmPair} onChange={e=>setConfirmPair(e.target.checked)}/> I confirm these files belong to the selected board design</label>}
      <button
        className="primary"
        disabled={
          busy ||
          !(slots.a || slots.b || selected.length || elsewhere.length) ||
          Boolean(slots.a && slots.a === slots.b)
        }
        onClick={apply}
      >
        Load selection
      </button>
    </>
  );
}
function Library({ data, call, onApply, busy,newBoard }) {
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [pages, setPages] = useState(null),
    [pageId, setPageId] = useState(''),
    [files, setFiles] = useState(null),
    [message, setMessage] = useState('');
  const activePage = data.library?.[0];
  const [cursor, setCursor] = useState(null),
    [loadingMore, setLoadingMore] = useState(false);
  const requestId = useRef(0);
  async function more() {
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const r = await call('listConfluenceHardwareSources', { searchQuery: search, searchCursor: cursor });
      if (id !== requestId.current) return;
      setPages((p) => [...new Map([...p, ...r.pages].map((page) => [page.id, page])).values()]);
      setCursor(r.nextCursor);
    } catch (e) {
      if (id === requestId.current) setMessage(e.message);
    } finally {
      if (id === requestId.current) setLoadingMore(false);
    }
  }
  useEffect(() => {
    let live = true;
    requestId.current++;
    setCursor(null);
    setLoadingMore(false);
    setPages(null);
    setPageId('');
    setFiles(null);
    setMessage('');
    call('listConfluenceHardwareSources', { searchQuery: search })
      .then((result) => {
        if (!live) return;
        const found = [...result.pages];
        if (!search && activePage && !found.some((p) => p.id === activePage.pageId))
          found.unshift({ id: activePage.pageId, title: activePage.pageTitle });
        setCursor(result.nextCursor);
        setPages(found);
        setPageId(found[0]?.id || '');
      })
      .catch((e) => {
        if (live) {
          setPages([]);
          setMessage(e.message);
        }
      });
    return () => {
      live = false;
    };
  }, [search, activePage?.pageId]);
  useEffect(() => {
    if (!pageId) return;
    let live = true;
    setFiles(null);
    setMessage('');
    call('listConfluenceHardwareSources', { pageId })
      .then((r) => {
        if (live) setFiles(r.files);
      })
      .catch((e) => {
        if (live) setMessage(e.message);
      });
    return () => {
      live = false;
    };
  }, [pageId]);
  return (
    <>
      <form
        className="page-search"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(query.trim());
        }}
      >
        <input
          aria-label="Page title"
          placeholder="Search by page title"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button type="submit">Search</button>
      </form>
      {pages?.length > 0 && (
        <label className="page-choice">
          {search ? 'Matching pages' : 'Linked pages'}
          <select value={pageId} onChange={(e) => setPageId(e.target.value)}>
            {pages.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>
        </label>
      )}
      {cursor && (
        <button className="quiet" disabled={loadingMore} onClick={more}>
          More matching pages
        </button>
      )}
      {message ? (
        <p role="alert">{message}</p>
      ) : !pages || (pageId && !files) ? (
        <p className="muted">Loading Confluence…</p>
      ) : !pages.length ? (
        <p className="muted">
          {search ? 'No pages match this title.' : 'No linked Confluence pages. Search by title.'}
        </p>
      ) : (
        <FileChoices
          key={pageId}
          files={files}
          library={[
            ...(data.library || []),
            ...data.files.filter((f) => [data.selection?.a, data.selection?.b].includes(f.id)),
          ]}
          current={data.selection}
          kind="Confluence"
          pageId={pageId}
          onApply={onApply}
          busy={busy} newBoard={newBoard}
        />
      )}
    </>
  );
}
export default function ImportDrawer({ data, close, call, onApply, busy, error }) {
  const [newBoard,setNewBoard]=useState(false),[confirmUpload,setConfirmUpload]=useState(false);
  const [revisionSlots,setRevisionSlots]=useState({a:data.ids?.a||'',b:data.ids?.b||''});
  const [confirmSaved,setConfirmSaved]=useState(false);
  const [tab, setTab] = useState('Jira'),
    [drag, setDrag] = useState(false);
  const dialog = useRef(null),
    picker = useRef(null);
  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  const upload = (files) => {
    if (!busy && files.length) onApply('upload', {files:Array.from(files),newBoard,confirmSameBoard:confirmUpload});
  };
  return (
    <dialog
      ref={dialog}
      className="import-drawer"
      aria-labelledby="import-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="section-head">
        <h2 id="import-title">Import hardware</h2>
        <button aria-label="Close import" disabled={busy} onClick={close}>
          ×
        </button>
      </div>
      {data.comparisons?.length>0&&<details><summary>Saved comparisons ({data.comparisons.length})</summary>
        {data.comparisons.map(row=><p key={row.comparisonId}><button disabled={busy||!row.available} onClick={()=>onApply('select-comparison',{comparisonId:row.comparisonId})}>{row.available?(row.filenames?.join(' → ')||row.name||'Fabrication'):'Unavailable source'}</button></p>)}</details>}
      {data.revisions?.length>0&&<details><summary>Open or compare registered revisions</summary><div className="revision-pair">{['a','b'].map(slot=><label key={slot}>{slot==='a'?'Baseline':'Candidate'}<select aria-label={slot==='a'?'Saved baseline revision':'Saved candidate revision'} value={revisionSlots[slot]} onChange={e=>setRevisionSlots({...revisionSlots,[slot]:e.target.value})}><option value="">None</option>{data.revisions.map(row=><option key={row.id} value={row.id} disabled={!row.available}>{row.name||'Unavailable revision'} · {row.id.slice(0,8)}</option>)}</select></label>)}</div>{data.revisions.some(row=>row.legacy&&[revisionSlots.a,revisionSlots.b].includes(row.id))&&revisionSlots.a&&revisionSlots.b&&<label><input type="checkbox" checked={confirmSaved} onChange={e=>setConfirmSaved(e.target.checked)}/> These older revisions belong to the same design</label>}<button disabled={busy||(!revisionSlots.a&&!revisionSlots.b)||revisionSlots.a&&revisionSlots.a===revisionSlots.b} onClick={()=>onApply('select-revisions',{...revisionSlots,confirmSameBoard:confirmSaved})}>Open selection</button></details>}
      {(data.boardId||data.comparisons?.length>0)&&<label><input type="checkbox" checked={newBoard} disabled={busy} onChange={e=>setNewBoard(e.target.checked)}/> Create new board (different design)</label>}
      <div className="source-tabs" role="tablist" aria-label="Hardware source">
        {['Jira', 'Confluence', 'Upload'].map((name, i, all) => (
          <button
            key={name}
            role="tab"
            id={'tab-' + name}
            aria-selected={tab === name}
            aria-controls="import-source"
            tabIndex={tab === name ? 0 : -1}
            disabled={busy}
            onKeyDown={(e) => {
              if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                const next = all[(i + (e.key === 'ArrowRight' ? 1 : 2)) % 3];
                setTab(next);
                document.getElementById('tab-' + next)?.focus();
              }
            }}
            onClick={() => setTab(name)}
          >
            {name}
          </button>
        ))}
      </div>
      <div id="import-source" role="tabpanel" aria-labelledby={'tab-' + tab}>
        {tab === 'Jira' ? (
          <FileChoices
            key={String(newBoard)} kind="Jira" newBoard={newBoard}
            files={data.files}
            library={data.library || []}
            current={data.selection}
            onApply={onApply}
            busy={busy}
          />
        ) : tab === 'Confluence' ? (
          <Library key={String(newBoard)} data={data} call={call} onApply={onApply} busy={busy} newBoard={newBoard} />
        ) : (
          <>
            <input
              ref={picker}
              hidden
              aria-label="Upload PCB files"
              type="file"
              accept={ACCEPT}
              multiple
              onChange={(e) => {
                upload(e.target.files);
                e.target.value = '';
              }}
            />
            <button
              className={'upload-drop' + (drag ? ' dragging' : '')}
              disabled={busy}
              onClick={() => picker.current.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                upload(e.dataTransfer.files);
              }}
            >
              Drop files here or browse
            </button>
            <small>KiCad revisions, Gerber layers, drill files or a ZIP · 3.5 MB per file</small>{data.boardId&&!newBoard&&<label><input type="checkbox" checked={confirmUpload} onChange={e=>setConfirmUpload(e.target.checked)}/> New revision belongs to this board</label>}
          </>
        )}
      </div>
      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}
      {busy && <p role="status">{String(busy).length > 16 ? busy : 'Saving review…'}</p>}
      <footer>
        <button className="quiet" onClick={() => onApply('sample',{newBoard})} disabled={busy}>
          No KiCad file handy? Load sample Rev A &amp; Rev B
        </button>
        {(data.selection || data.stale) && (
          <button
            disabled={busy}
            className="quiet clear-review"
            title="Unload this review. Source attachments and Jira work are kept."
            onClick={() => onApply('clear-review')}
          >
            Clear
          </button>
        )}
      </footer>
    </dialog>
  );
}
