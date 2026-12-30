// Hide Slack's workspace column (the left strip that lists every workspace the user is in)
// before taking a screenshot of the sandbox, so other workspaces' icons cannot get into an image.
//
// Usage: pass this whole file as the `text` of Claude in Chrome's javascript_tool, in the
// sandbox tab only, BEFORE the first screenshot. Take screenshots, then run
// tools/show-workspace-column.js to put the column back.
//
// It returns {ok: true, ...} when the column is hidden and checked. It THROWS (so the tool
// shows an error) when the column is not found or still shows an icon: in that case do NOT
// take a screenshot. Run it again, or crop the left strip off the image.
// Inline !important styles are used because they beat the extension's own !important rules.
(() => {
  const STOP = 'DO NOT TAKE A SCREENSHOT: ';
  const column = document.querySelector('.p-workspace_switcher_prototype');
  const wrapper = document.querySelector('.p-client_workspace_wrapper');
  if (!column || !wrapper) {
    throw new Error(`${STOP}the workspace column (.p-workspace_switcher_prototype) or the client wrapper was not found. Is this the Slack client page? Slack's DOM may have changed.`);
  }
  const set = (el, props) => {
    if (el.dataset.tabaneShotSaved === undefined) el.dataset.tabaneShotSaved = el.getAttribute('style') ?? '';
    for (const [k, v] of Object.entries(props)) el.style.setProperty(k, v, 'important');
  };
  set(column, { display: 'none' });
  set(wrapper, { 'margin-left': '0', width: '100%' });

  const visibleIcons = [];
  for (const el of document.querySelectorAll('.p-team_sidebar, [class*="team_icon"]')) {
    const b = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    if (b.width > 0 && b.height > 0 && b.left < 70 && cs.visibility !== 'hidden' && cs.display !== 'none') {
      visibleIcons.push(`${el.className}`.slice(0, 50));
    }
  }
  const columnBox = column.getBoundingClientRect();
  const wrapperLeft = wrapper.getBoundingClientRect().left;
  if (columnBox.width > 0 || visibleIcons.length > 0 || wrapperLeft > 0) {
    throw new Error(`${STOP}the column is still visible (column width ${columnBox.width}, wrapper left ${wrapperLeft}, icons ${visibleIcons.length}: ${visibleIcons.join(' | ')}).`);
  }
  return { ok: true, columnWidth: columnBox.width, wrapperLeft, message: 'workspace column hidden; screenshots are safe. Run tools/show-workspace-column.js afterwards.' };
})()
