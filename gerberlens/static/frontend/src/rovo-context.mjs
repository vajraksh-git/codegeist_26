const line=value=>String(value??'').replace(/[\r\n\t]+/g,' ').trim().slice(0,240);

// Forge currently exposes only new-conversation opening. Keep just the identifiers
// required by existing permission-checked actions in the native conversation.
export function boardChatPrompt({issueKey,boardName,boardId,comparisonId,revisionSlot,artworkId,componentRef,explain=false}){
  const revision={a:'Older',b:'Newer',art:'Fabrication'}[revisionSlot]||'Selected';
  return [
    'GerberLens board: '+line(boardName)+' ('+line(issueKey)+'). '+revision+' view.',
    'Exact tool context: issueKey '+line(issueKey)+'; expectedBoardId '+line(boardId)+'; comparisonId '+line(comparisonId)+'; revisionSlot '+line(revisionSlot)+'.',
    artworkId?'Artwork identity (expectedArtwork): '+line(artworkId)+'.':'',
    componentRef?'Selected component (componentRef): '+line(componentRef)+'.':'',
    explain?'Explain this component briefly using recorded component and pin details.':'I would like to ask questions about this board. Confirm its identity using Get board details, then let me ask.',
    'Use the exact identifiers above with the authorized tools. If unavailable or ambiguous, ask me to reopen the intended board. Cite evidence and keep replies concise.'
  ].filter(Boolean).join('\n');
}
