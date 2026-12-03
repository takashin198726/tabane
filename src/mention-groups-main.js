// Runs in the page's MAIN world (see manifest "world": "MAIN"): Slack's editor instance is
// only reachable from here.
//
// src/mention-groups.js (isolated world) shows a menu after a click on a <ts-mention> in a
// composer. Each menu item carries data-from (the user the mention has to belong to) and either
//   - data-group-id and data-label ("@handle"): a user group to put in the mention's place, or
//   - data-members (JSON [{ id, label }]): a roster, whose members are each mentioned in its place.
// This script acts on real clicks only (event.isTrusted): it remembers the mention that was
// clicked last and, on a click on a menu item, asks the editor to replace that mention. On
// success it sets data-swapped="true" on the item, which is how the other script learns the
// outcome. There is no message a script could send to trigger a replacement.
//
// Slack's composer is Quill. A mention is text carrying the format
//   slackmention: { id, label, mention, unverified }
// where users have a U…/W… id with mention: false and user groups an S… id with mention: true.
// One <ts-mention> element is rendered per mention op, in order, except that adjacent mentions
// of the same person are reported as a single op.
(() => {
  const SELECTORS = {
    mention: 'ts-mention',
    composerMention: '.ql-editor ts-mention',
    editor: '.ql-editor',
    // Holds the Quill instance as the expando property below.
    container: '.ql-container',
    // Built by src/mention-groups.js.
    menu: '.tabane-mention-menu',
    menuItem: '.tabane-mention-menu__item',
  };
  const DONE_ATTR = 'data-swapped';
  const QUILL_PROPERTY = '__quill';
  const GROUP_ID = /^S[A-Z0-9]{2,}$/;
  const USER_ID = /^[UW][A-Z0-9]{2,}$/;
  // No whitespace, no second "@", no control or invisible format characters.
  const LABEL = /^@[^\s@\p{C}]{1,100}$/u;
  // A person's label is "@" and a display name, which may contain spaces.
  const MEMBER_LABEL = /^@[^\s\p{C}][^\p{C}]{0,99}$/u;
  const MAX_MEMBERS = 100;
  const isString = (value) => typeof value === 'string';

  const mentionOp = (id, label, isGroup) => ({ insert: label, attributes: { slackmention: { id, label, mention: isGroup, unverified: false } } });

  // The members of a roster item: two or more different people, or null.
  function parseMembers(json) {
    let list;
    try {
      list = JSON.parse(json);
    } catch {
      return null;
    }
    if (!Array.isArray(list) || list.length < 2 || list.length > MAX_MEMBERS) {
      return null;
    }
    const valid = list.every((member) => isString(member?.id) && USER_ID.test(member.id) && isString(member.label) && MEMBER_LABEL.test(member.label));
    return valid && new Set(list.map((member) => member.id)).size === list.length ? list : null;
  }

  // What a menu item asks for: { from, replacement } or null. replacement(op, present) returns
  // the ops to put in place of the mention op, given the ids mentioned in the composer. A roster
  // keeps the op itself for the person it stands for, so that mention stays as Slack made it.
  function parseRequest({ groupId, label, members: json, from }) {
    if (!isString(from) || !USER_ID.test(from)) {
      return null;
    }
    if (json !== undefined) {
      const members = parseMembers(json);
      if (!members?.some((member) => member.id === from)) {
        return null;
      }
      return {
        from,
        replacement: (op, present) =>
          members
            .filter((member) => member.id === from || !present.includes(member.id))
            .flatMap((member, i) => [...(i > 0 ? [{ insert: ' ' }] : []), member.id === from ? op : mentionOp(member.id, member.label, false)]),
      };
    }
    if (![groupId, label].every(isString) || !GROUP_ID.test(groupId) || !LABEL.test(label)) {
      return null;
    }
    return { from, replacement: () => [mentionOp(groupId, label, true)] };
  }

  // Position of the nth mention op in the editor contents: { index, length, op, endsLine }
  // or null. endsLine: nothing but a line break follows the mention.
  function locateMention(ops, nth) {
    let index = 0;
    let seen = -1;
    for (const [i, op] of ops.entries()) {
      const length = typeof op.insert === 'string' ? op.insert.length : 1;
      if (op.attributes?.slackmention) {
        seen += 1;
        if (seen === nth) {
          const next = ops[i + 1]?.insert;
          return { index, length, op, endsLine: next === undefined || (typeof next === 'string' && next.startsWith('\n')) };
        }
      }
      index += length;
    }
    return null;
  }

  function replace(mentionEl, replacement) {
    const editor = mentionEl.closest(SELECTORS.editor);
    const quill = editor?.closest(SELECTORS.container)?.[QUILL_PROPERTY];
    if (!quill) {
      return false;
    }
    const elements = Array.from(editor.querySelectorAll(SELECTORS.mention));
    const ops = quill.getContents().ops;
    // Elements and ops are matched by position, which only holds while there is one op per
    // element; the element and its op must then describe the same mention.
    if (elements.length !== ops.filter((op) => op.attributes?.slackmention).length) {
      return false;
    }
    const found = locateMention(ops, elements.indexOf(mentionEl));
    if (!found || found.op.attributes.slackmention.id !== mentionEl.dataset.id || found.op.insert !== mentionEl.textContent) {
      return false;
    }
    const present = ops.filter((op) => op.attributes?.slackmention).map((op) => op.attributes.slackmention.id);
    const inserted = replacement(found.op, present);
    quill.updateContents(
      {
        ops: [...(found.index > 0 ? [{ retain: found.index }] : []), { delete: found.length }, ...inserted, ...(found.endsLine ? [{ insert: ' ' }] : [])],
      },
      'user',
    );
    quill.focus();
    // While the caret sits right after a mention Slack shows its mention autocomplete, and Enter
    // picks a suggestion instead of sending. So the caret goes one character further; at the end
    // of a line that character is the space added above.
    const length = inserted.reduce((sum, op) => sum + op.insert.length, 0);
    quill.setSelection(found.index + length + 1, 0, 'user');
    return true;
  }

  // The mention hit by the last real click outside the menu; the menu on screen belongs to it.
  let clickedMention = null;

  document.addEventListener(
    'click',
    (event) => {
      const target = event.target;
      if (!event.isTrusted || typeof target?.closest !== 'function') {
        return;
      }
      if (!target.closest(SELECTORS.menu)) {
        clickedMention = target.closest(SELECTORS.composerMention);
        return;
      }
      const item = target.closest(SELECTORS.menuItem);
      const request = item && parseRequest(item.dataset);
      if (!request || !clickedMention?.isConnected || clickedMention.dataset?.id !== request.from) {
        return;
      }
      try {
        if (replace(clickedMention, request.replacement)) {
          item.setAttribute(DONE_ATTR, 'true');
        }
      } catch (error) {
        console.warn('[tabane] could not replace the mention:', error);
      }
    },
    true,
  );
})();
