// Service worker. Hands the user group directory (data/usergroups.json, written by
// tools/fetch-usergroups.mjs) to the extension's own content scripts. The file is not web
// accessible, so a page cannot fetch it. DIRECTORY_REQUEST matches the export of the same name
// in src/lib/mention-groups.js.
const DIRECTORY_REQUEST = 'tabane:usergroups';
const DIRECTORY_URL = chrome.runtime.getURL('data/usergroups.json');

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message?.type !== DIRECTORY_REQUEST) {
    return false;
  }
  fetch(DIRECTORY_URL, { cache: 'no-store' })
    .then((response) => response.json())
    .then(sendResponse, () => sendResponse(null));
  // Keeps the channel open until sendResponse runs.
  return true;
});
