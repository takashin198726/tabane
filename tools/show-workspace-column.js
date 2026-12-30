// Put Slack's workspace column back after tools/hide-workspace-column.js.
// Usage: pass this whole file as the `text` of Claude in Chrome's javascript_tool.
// Returns {ok: true} when the column is visible again; throws when it is not.
(() => {
  const column = document.querySelector('.p-workspace_switcher_prototype');
  const wrapper = document.querySelector('.p-client_workspace_wrapper');
  for (const el of [column, wrapper]) {
    if (!el || el.dataset.tabaneShotSaved === undefined) continue;
    const saved = el.dataset.tabaneShotSaved;
    if (saved === '') el.removeAttribute('style'); else el.setAttribute('style', saved);
    delete el.dataset.tabaneShotSaved;
  }
  const width = column ? column.getBoundingClientRect().width : 0;
  const hiddenByUs = [column, wrapper].some((el) => el && el.dataset.tabaneShotSaved !== undefined);
  if (hiddenByUs) throw new Error('the workspace column was not restored');
  return { ok: true, columnWidth: width, note: width === 0 ? 'column width is 0: it is hidden by the page itself (not by this tool), e.g. the extension is off' : 'restored' };
})()
