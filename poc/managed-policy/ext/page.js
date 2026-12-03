// Shows what chrome.storage.managed holds and when it changed. summary() is also what the scripts
// in the parent directory read through the DevTools protocol.
let changes = 0;
chrome.storage.onChanged.addListener((_changes, area) => {
  if (area === 'managed') {
    changes += 1;
  }
});

globalThis.summary = async () => {
  const all = await chrome.storage.managed.get(null);
  const lists = Object.values(all.rosters?.workspaces ?? {}).flat();
  return {
    bytes: JSON.stringify(all).length,
    rosters: lists.length,
    people: lists.reduce((n, roster) => n + (roster.members?.length ?? 0), 0),
    first: lists[0]?.name ?? null,
    changes,
  };
};

let shown = '';
async function render() {
  const text = JSON.stringify(await globalThis.summary(), null, 1);
  document.getElementById('state').textContent = text;
  if (text !== shown) {
    shown = text;
    const item = document.createElement('li');
    item.textContent = `${new Date().toLocaleTimeString()} ${text.replace(/\s+/g, ' ')}`;
    document.getElementById('log').append(item);
  }
}
render();
setInterval(render, 2000);
