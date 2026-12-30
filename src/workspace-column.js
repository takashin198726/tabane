// Content script (isolated world, document_start): applies the workspace column switch
// (workspaceSwitcher.column in the options page).
//
// The column is shown by src/workspace-switcher.css unless html has the class set here. The
// ChromeOS disguise that fills it (src/workspace-switcher.js) runs in the MAIN world, which
// cannot read chrome.storage and has to decide before Slack's scripts run, so the switch is
// also copied into the page's localStorage, where that script reads it on the next load.
(() => {
  const MIRROR_KEY = 'tabane.workspaceColumn'; // 'on' | 'off'
  const show = (on) => document.documentElement.classList.toggle('tabane-no-workspace-column', !on);

  // What the last load learned, so that a switched-off column does not flash up before
  // storage answers.
  try {
    if (window.localStorage.getItem(MIRROR_KEY) === 'off') {
      show(false);
    }
  } catch {
    // Storage is blocked: the class follows the setting below.
  }

  async function apply() {
    let on;
    try {
      const { workspaceSwitcher } = await chrome.storage.sync.get('workspaceSwitcher');
      on = workspaceSwitcher?.column !== false;
    } catch {
      return; // keep what was last known
    }
    show(on);
    try {
      window.localStorage.setItem(MIRROR_KEY, on ? 'on' : 'off');
    } catch {
      // The disguise stays on: it only reads this copy.
    }
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'sync' && 'workspaceSwitcher' in changes) {
      apply();
    }
  });
  apply();
})();
