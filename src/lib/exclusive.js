// One Slack popover at a time across tabane's features. The fixed emoji row (src/fixed-emoji.js)
// and the bookmark buttons (src/bookmarks.js) each drive a Slack popover (the emoji picker,
// "More actions"); Slack shows one popover at a time, so a second feature opening its own would
// close the first's under it. The one that comes second is turned away instead, and says so.
//
// The claim is an attribute on the root element, so it is shared by every content script in the
// page without sharing a module, and it can be seen from outside.
const ATTRIBUTE = 'data-tabane-exclusive';

// Returns a release function when `owner` now holds the claim, or null when another holds it.
// Release is a no-op unless the claim is still owner's.
export function acquire(root, owner) {
  if (root.hasAttribute(ATTRIBUTE)) {
    return null;
  }
  root.setAttribute(ATTRIBUTE, owner);
  return () => {
    if (root.getAttribute(ATTRIBUTE) === owner) {
      root.removeAttribute(ATTRIBUTE);
    }
  };
}

// Who holds the claim, or null.
export const heldBy = (root) => root.getAttribute(ATTRIBUTE);
