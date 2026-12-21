import React, { useEffect, useRef, useState } from 'react';
import { ACCEPT, PCB_FILE, validateUpload, uploadSelection } from '../../../src/pcb/uploads.mjs';
import { fileLabel } from '../../../src/pcb/layers.mjs';

function FileChoices({ files, current, library, kind, pageId, onApply, busy, newBoard=false, destination='', hasExistingBoard=false, error='' }) {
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
          ? 'No PCB files attached to this issue.'
          : 'No PCB files on this page.'}
      </p>
    );
  const pairError = slots.a && slots.a === slots.b ? 'Choose two different files to compare.' : '';
  const hasSelection = !!(slots.a || slots.b || selected.length || elsewhere.length);
  const all = artwork.length > 0 && artwork.every((f) => selected.includes(f.id));
  const isCompare = !!(slots.a && slots.b);
  const totalCount = (slots.a ? 1 : 0) + (slots.b ? 1 : 0) + selected.length + elsewhere.length;
  const maxArtExceeded = selected.length + elsewhere.length > 32;
  const sizeExceeded = [...[slots.a, slots.b].filter(Boolean), ...selected]
    .map(currentFile)
    .find((f) => f && f.size > 12 * 1024 * 1024);
  const totalBytes = [...[slots.a, slots.b].filter(Boolean), ...selected]
    .map(currentFile)
    .reduce((sum, f) => sum + (f?.size || 0), 0);
  const inlineError =
    pairError ||
    (maxArtExceeded ? 'Select up to 32 fabrication files.' : '') ||
    (sizeExceeded ? sizeExceeded.name + ' exceeds the 12 MB limit.' : '') ||
    (totalBytes > 24 * 1024 * 1024 ? 'Selected files exceed the 24 MB review limit.' : '');
  const apply = (confirmedPair = confirmPair) => {
    if (kind === 'Jira')
      return onApply('import', {
        expectedSelection: active,
        artworkSlot,
        confirmPair: confirmedPair,
        confirmSameBoard: destination === 'existing' || confirmedPair,
        newBoard,
        ...slots,
        art: [...elsewhere, ...selected],
      });
    const input = {
      pageId,
      artworkSlot,
      confirmPair: confirmedPair,
      confirmSameBoard: destination === 'existing' || confirmedPair,
      newBoard,
      expectedSelection: active,
      gerberAttachmentIds: selected,
    };
    for (const [slot, key] of [
      ['a', 'revAAttachmentId'],
      ['b', 'revBAttachmentId'],
    ]) {
      if (newBoard || slots[slot] !== (active[slot] || '')) input[key] = slots[slot] || '';
    }
    return onApply('importFromConfluence', input);
  };
  const needsDestination = hasExistingBoard && !destination;
  const canSubmit = hasSelection && !inlineError && !needsDestination && !busy;
  const lowOverlapPrompt = /share few component references/i.test(error || '');
  return (
    <>
      <p className="muted">Pick one PCB file to view, or Before and After files to compare.</p>
      {boards.length > 0 && (
        <div className="revision-pair pair-with-swap">
          {['a', 'b'].map((slot) => (
            <label key={slot}>
              {slot === 'a' ? 'Before (.kicad_pcb)' : 'After (.kicad_pcb)'}
              <select
                aria-label={slot === 'a' ? 'Before (.kicad_pcb)' : 'After (.kicad_pcb)'}
                value={slots[slot]}
                onChange={(e) => { setConfirmPair(false); setSlots({ ...slots, [slot]: e.target.value }); }}
              >
                <option value="">None</option>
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
          <button
            type="button"
            className="swap-btn"
            aria-label="Swap comparison order"
            title="Swap Before and After"
            disabled={busy || (!slots.a && !slots.b)}
            onClick={() => setSlots((prev) => ({ a: prev.b, b: prev.a }))}
          >
            ⇄ Swap
          </button>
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
      {selected.length > 0 && (slots.a || slots.b) && (
        <label className="artwork-binding">
          Fabrication layers belong to
          <select value={artworkSlot} onChange={(e) => setArtworkSlot(e.target.value)}>
            <option value="">Keep current match</option>
            {['a', 'b']
              .filter((slot) => slots[slot])
              .map((slot) => (
                <option key={slot} value={slot}>
                  {slot === 'a' ? 'Before' : 'After'} · {currentFile(slots[slot])?.name || slots[slot]}
                </option>
              ))}
          </select>
        </label>
      )}
      <div className="file-preview">
        <strong>Selection</strong>
        <p>
          {[slots.a, slots.b]
            .filter(Boolean)
            .map((id) => currentFile(id)?.name || id)
            .join(' → ') || 'Fabrication files only'}
          {selected.length ? ' · ' + selected.length + ' fabrication file(s)' : ''}
          {totalCount ? '' : ' · Select at least one file'}
        </p>
        {inlineError && <p role="alert">{inlineError}</p>}
      </div>
      {lowOverlapPrompt && !confirmPair && (
        <div className="inline-confirm" role="alert">
          <p>These files share few part references. Confirm they are versions of the same board before comparing.</p>
          <div className="actions">
            <button type="button" className="primary" disabled={busy} onClick={() => { setConfirmPair(true); apply(true); }}>
              Confirm and compare
            </button>
          </div>
        </div>
      )}
      <div className="import-actions">
        <button
          className="primary"
          disabled={!canSubmit}
          onClick={() => apply(false)}
        >
          {isCompare ? 'Compare files' : 'Open PCB'}
        </button>
        {needsDestination && <small className="muted">Choose Add to this board or Create a new board.</small>}
      </div>
    </>
  );
}
function Library({ data, call, onApply, busy, newBoard, destination, hasExistingBoard, error }) {
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState(''),
    [showSearch, setShowSearch] = useState(false),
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
  const needsSearch = showSearch || !!search || (Array.isArray(pages) && pages.length === 0);
  return (
    <>
      {pages?.length > 0 && (
        <div className="page-row">
          <label className="page-choice">
            {search ? 'Matching Confluence pages' : 'Linked Confluence pages'}
            <select value={pageId} onChange={(e) => setPageId(e.target.value)}>
              {pages.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </label>
          {!needsSearch && (
            <button type="button" className="quiet" onClick={() => setShowSearch(true)}>
              Search other pages
            </button>
          )}
        </div>
      )}
      {needsSearch && (
        <form
          className="page-search"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(query.trim());
          }}
        >
          <input
            aria-label="Page title"
            placeholder="Search Confluence by page title"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button type="submit">Search</button>
          {(search || (pages && pages.length > 0)) && (
            <button
              type="button"
              className="quiet"
              onClick={() => {
                setQuery('');
                setSearch('');
                setShowSearch(false);
              }}
            >
              {search ? 'Linked pages' : 'Cancel'}
            </button>
          )}
        </form>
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
          {search ? 'No pages match this title.' : 'No linked Confluence pages. Search by title above.'}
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
          busy={busy}
          newBoard={newBoard}
          destination={destination}
          hasExistingBoard={hasExistingBoard}
          error={error}
        />
      )}
    </>
  );
}
export default function ImportDrawer({ data, close, call, onApply, busy, error, inline = false, hideTitle = false }) {
  const hasExistingBoard = !!(data.boardId || data.comparisons?.length > 0);
  const [destination, setDestination] = useState('');
  const newBoard = hasExistingBoard && destination === 'new';
  const [revisionSlots, setRevisionSlots] = useState({ a: data.ids?.a || '', b: data.ids?.b || '' });
  const [confirmSaved, setConfirmSaved] = useState(false);
  const [uploadFiles, setUploadFiles] = useState([]), [uploadError, setUploadError] = useState(''), [preview, setPreview] = useState([]), [validating, setValidating] = useState(false), [compareUpload, setCompareUpload] = useState(false);
  const previewGeneration = useRef(0);
  const [tab, setTab] = useState('Upload'),
    [drag, setDrag] = useState(false);
  const dialog = useRef(null),
    picker = useRef(null);
  useEffect(() => {
    if (inline) return;
    const el = dialog.current;
    el.showModal();
    return () => el.close();
  }, []);
  const upload = async (files) => {
    if (busy || !files.length) return;
    const selection = Array.from(files), generation = ++previewGeneration.current;
    setUploadFiles([]); setPreview([]); setUploadError(''); setValidating(true);
    try {
      selection.forEach(validateUpload); uploadSelection(selection);
      const { parseFile } = await import('../../../src/pcb/import.mjs');
      const results = [];
      for (const file of selection) {
        const board = await parseFile(file.name, new Uint8Array(await file.arrayBuffer()));
        results.push({
          name: file.name,
          summary: board.format === 'kicad' ? board.components.length + ' components' : board.layers.length + ' layer(s)',
          dimensions: (board.bounds[2] - board.bounds[0]).toFixed(1) + ' × ' + (board.bounds[3] - board.bounds[1]).toFixed(1) + ' mm',
        });
      }
      if (generation === previewGeneration.current) { setUploadFiles(selection); setPreview(results); }
    } catch (e) { if (generation === previewGeneration.current) setUploadError(e.message); }
    finally { if (generation === previewGeneration.current) setValidating(false); }
  };
  const uploadPcbCount = uploadFiles.filter((f) => PCB_FILE.test(f.name)).length;
  const uploadIsCompare = uploadPcbCount === 2 || (destination === 'existing' && uploadPcbCount === 1 && compareUpload);
  const needsUploadDestination = hasExistingBoard && !destination;
  const unrelatedError = /unrelated to the selected board/i.test(error || '');
  const Wrapper = inline ? 'section' : 'dialog';
  return (
    <Wrapper
      ref={dialog}
      className={inline ? 'file-manager' : 'import-drawer'}
      aria-label={hideTitle ? 'PCB files' : undefined}
      aria-labelledby={hideTitle ? undefined : 'import-title'}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      {(!hideTitle || !inline) && (
        <div className="section-head">
          <h2 id="import-title">PCB files</h2>
          {!inline && <button aria-label="Close PCB files" disabled={busy} onClick={close}>×</button>}
        </div>
      )}
      <div className="source-tabs" role="tablist" aria-label="PCB file source">
        {['Upload', 'Jira', 'Confluence'].map((name, i, all) => (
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
            {name === 'Jira' ? 'Jira files' : name === 'Confluence' ? 'Confluence files' : name}
          </button>
        ))}
      </div>
      {hasExistingBoard && (
        <fieldset className="import-destination">
          <legend>Destination</legend>
          <div className="destination-choices" role="radiogroup" aria-label="Board destination">
            <label className={'destination-choice' + (destination === 'existing' ? ' selected' : '')}>
              <input
                type="radio"
                name="board-destination"
                value="existing"
                checked={destination === 'existing'}
                disabled={busy}
                onChange={() => setDestination('existing')}
              />
              Add to this board
            </label>
            <label className={'destination-choice' + (destination === 'new' ? ' selected' : '')}>
              <input
                type="radio"
                name="board-destination"
                value="new"
                checked={destination === 'new'}
                disabled={busy}
                onChange={() => setDestination('new')}
              />
              Create a new board
            </label>
          </div>
        </fieldset>
      )}
      <div id="import-source" role="tabpanel" aria-labelledby={'tab-' + tab}>
        {tab === 'Jira' ? (
          <FileChoices
            key={String(newBoard)}
            kind="Jira"
            newBoard={newBoard}
            destination={destination}
            hasExistingBoard={hasExistingBoard}
            files={data.files}
            library={data.library || []}
            current={data.selection}
            onApply={onApply}
            busy={busy}
            error={error}
          />
        ) : tab === 'Confluence' ? (
          <Library
            key={String(newBoard)}
            data={data}
            call={call}
            onApply={onApply}
            busy={busy}
            newBoard={newBoard}
            destination={destination}
            hasExistingBoard={hasExistingBoard}
            error={error}
          />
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
            <small>KiCad PCB, Gerber, drill files, or ZIP · max 3.5 MB per file</small>
            {validating && <p role="status">Checking file geometry…</p>}
            {uploadError && <p role="alert" className="notice error">{uploadError}</p>}
            {uploadFiles.length > 0 && (
              <div className="file-preview">
                <strong>Ready to open</strong>
                <ul>
                  {uploadFiles.map((f) => (
                    <li key={f.name}>
                      {f.name} · {(f.size / 1024).toFixed(1)} KB · {PCB_FILE.test(f.name) ? 'KiCad' : fileLabel(f.name)} · {preview.find((p) => p.name === f.name)?.summary} · {preview.find((p) => p.name === f.name)?.dimensions}
                    </li>
                  ))}
                </ul>
                {destination === 'existing' && uploadPcbCount === 1 && (
                  <label className="compare-toggle">
                    <input type="checkbox" checked={compareUpload} onChange={(e) => setCompareUpload(e.target.checked)} />
                    Compare with current version
                  </label>
                )}
                <div className="import-actions">
                  <button
                    className="primary"
                    disabled={busy || validating || needsUploadDestination}
                    onClick={() =>
                      onApply('upload', {
                        files: uploadFiles,
                        newBoard,
                        confirmSameBoard: destination === 'existing',
                        singleView: !uploadIsCompare,
                      })
                    }
                  >
                    {uploadIsCompare ? 'Compare files' : 'Open PCB'}
                  </button>
                  {needsUploadDestination && <small className="muted">Choose Add to this board or Create a new board.</small>}
                </div>
              </div>
            )}
          </>
        )}
      </div>
      {(data.comparisons?.length > 0 || data.revisions?.length > 0) && (
        <div className="saved-sources">
          {data.comparisons?.length > 0 && (
            <details>
              <summary>Saved comparisons ({data.comparisons.length})</summary>
              {data.comparisons.map((row) => (
                <p key={row.comparisonId}>
                  <button
                    disabled={busy || !row.available}
                    onClick={() => onApply('select-comparison', { comparisonId: row.comparisonId })}
                  >
                    {row.available ? row.filenames?.join(' → ') || row.name || 'Fabrication' : 'Unavailable source'}
                  </button>
                </p>
              ))}
            </details>
          )}
          {data.revisions?.length > 0 && (
            <details>
              <summary>Saved versions ({data.revisions.length})</summary>
              <div className="revision-pair pair-with-swap">
                {['a', 'b'].map((slot) => (
                  <label key={slot}>
                    {slot === 'a' ? 'Before' : 'After'}
                    <select
                      aria-label={slot === 'a' ? 'Saved before version' : 'Saved after version'}
                      value={revisionSlots[slot]}
                      onChange={(e) => setRevisionSlots({ ...revisionSlots, [slot]: e.target.value })}
                    >
                      <option value="">None</option>
                      {data.revisions.map((row) => (
                        <option key={row.id} value={row.id} disabled={!row.available}>
                          {row.name || 'Unavailable version'}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <button
                  type="button"
                  className="swap-btn"
                  aria-label="Swap saved version order"
                  title="Swap Before and After"
                  disabled={busy || (!revisionSlots.a && !revisionSlots.b)}
                  onClick={() => setRevisionSlots((prev) => ({ a: prev.b, b: prev.a }))}
                >
                  ⇄ Swap
                </button>
              </div>
              {data.revisions.some((row) => row.legacy && [revisionSlots.a, revisionSlots.b].includes(row.id)) &&
                revisionSlots.a &&
                revisionSlots.b && (
                  <label>
                    <input type="checkbox" checked={confirmSaved} onChange={(e) => setConfirmSaved(e.target.checked)} />
                    Confirm these earlier versions belong to the same board
                  </label>
                )}
              <button
                disabled={busy || (!revisionSlots.a && !revisionSlots.b) || (revisionSlots.a && revisionSlots.a === revisionSlots.b)}
                onClick={() => onApply('select-revisions', { ...revisionSlots, confirmSameBoard: confirmSaved })}
              >
                {revisionSlots.a && revisionSlots.b ? 'Compare files' : 'Open PCB'}
              </button>
            </details>
          )}
        </div>
      )}
      {error && (
        <div className="notice error" role="alert">
          <p>{error}</p>
          {unrelatedError && hasExistingBoard && destination !== 'new' && (
            <button type="button" onClick={() => setDestination('new')}>
              Create a new board instead
            </button>
          )}
        </div>
      )}
      {busy && <p role="status">{String(busy).length > 16 ? busy : 'Checking and saving files…'}</p>}
      {(data.selection || data.stale) && (
        <footer>
          <button
            disabled={busy}
            className="quiet clear-review"
            title="Unload this board. Source files and Jira tasks are kept."
            onClick={() => onApply('clear-review')}
          >
            Clear
          </button>
        </footer>
      )}
    </Wrapper>
  );
}
