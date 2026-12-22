import React from 'react';
import './workspace.css';

export function WorkspaceFrame({ collapsed, children }) {
  return <div className={'workbench' + (collapsed ? ' workbench-collapsed' : '')}>{children}</div>;
}

export function WorkspaceNavigation({ tabs, active, onSelect }) {
  function navigate(event, index) {
    const offsets = { ArrowRight: 1, ArrowLeft: -1 };
    let next;
    if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = tabs.length - 1;
    else if (event.key in offsets) next = (index + offsets[event.key] + tabs.length) % tabs.length;
    else return;
    event.preventDefault();
    onSelect(tabs[next].id);
    document.getElementById('workspace-tab-' + tabs[next].id)?.focus();
  }

  return <nav className="workbench-navigation" role="tablist" aria-label="Board workspace">
    {tabs.map(({ id, label }, index) => (
      <button key={id} id={'workspace-tab-' + id} role="tab"
        aria-selected={active === id} aria-controls="workspace-panel"
        tabIndex={active === id ? 0 : -1}
        onClick={() => onSelect(id)} onKeyDown={event => navigate(event, index)}>
        {label}
      </button>
    ))}
  </nav>;
}
