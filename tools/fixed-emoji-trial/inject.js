// Investigation only. Paste into the console (or javascript_tool) of a Slack tab: it adds N fixed-emoji buttons to
// every hover toolbar, in one of two placements, and nothing is persisted (reload the page to remove it).
//   window.__fe.set(n, mode)        mode: 'inline' (inside the toolbar) | 'row' (a second bar under it) | 'off'
//   window.__fe.fakeButtons(true)   adds three stand-ins for tabane's link / Markdown link / open-in-tab buttons
//   window.__fe.sheet(width, ns)    contact sheet: one toolbar per N and mode, drawn in a box `width` px wide
// It reuses Slack's own classes (c-message_actions__*) so the buttons look like Slack's own.
(() => {
  const EMOJI = ['👍', '🎉', '🙏', '❤️', '😂', '🔥', '💯', '😍', '🤔', '😢', '👏', '🚀', '💡', '✨', '👋', '😊', '💪', '🙇', '🆗', '👌'];
  const state = { n: 0, mode: 'off', fake: false };
  const GROUP = '[data-qa="message-actions"]';

  const wrap = (glyph) => {
    const item = document.createElement('div');
    item.className = 'c-message_actions__overflow_item tabane-fixed';
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'c-button-unstyled c-message_actions__button c-message_actions__emoji_button';
    b.textContent = glyph;
    b.style.cssText = 'font-size:16px;line-height:1';
    item.append(b);
    return item;
  };

  function augment(container) {
    container.querySelectorAll('.tabane-fixed, .tabane-fixed-row, .tabane-fake').forEach((e) => e.remove());
    const group = container.querySelector(GROUP);
    if (!group) return;
    const addReaction = group.querySelector('[data-qa="add_reaction"]')?.closest('.c-message_actions__overflow_item');
    if (state.fake) {
      const model = group.querySelector('[data-qa="share_message"]')?.closest('.c-message_actions__overflow_item');
      const more = group.querySelector('[data-qa="more_message_actions"]')?.closest('.c-message_actions__overflow_item');
      for (const label of ['link', 'md', 'tab']) {
        if (!model || !more) break;
        const c = model.cloneNode(true);
        c.classList.add('tabane-fake');
        const btn = c.querySelector('button');
        btn.removeAttribute('data-qa');
        const svg = c.querySelector('svg');
        if (svg) svg.innerHTML = `<text x="50%" y="62%" text-anchor="middle" font-size="9" fill="currentColor">${label}</text>`;
        more.before(c);
      }
    }
    if (state.mode === 'inline' && addReaction) {
      for (const e of EMOJI.slice(0, state.n)) addReaction.before(wrap(e));
    } else if (state.mode === 'row' && state.n > 0) {
      const row = document.createElement('div');
      row.className = 'c-message_actions__group c-message-actions--hover-actions tabane-fixed-row';
      row.style.cssText = 'position:absolute;top:44px;right:0;display:flex;flex-wrap:wrap;justify-content:flex-end;width:max-content;max-width:var(--tabane-row-max,336px)';
      for (const e of EMOJI.slice(0, state.n)) row.append(wrap(e));
      container.append(row);
    }
  }

  const apply = () => document.querySelectorAll('.c-message_actions__container').forEach(augment);
  const obs = new MutationObserver((muts) => {
    for (const m of muts) for (const n of m.addedNodes) {
      if (n.nodeType !== 1 || n.classList?.contains('tabane-fixed') || n.classList?.contains('tabane-fixed-row') || n.classList?.contains('tabane-fake')) continue;
      const c = n.matches?.('.c-message_actions__container') ? n : n.querySelector?.('.c-message_actions__container');
      if (c) augment(c);
    }
  });
  obs.observe(document.body, { childList: true, subtree: true });

  function sheet(width, ns, opts = {}) {
    document.getElementById('fe-sheet')?.remove();
    const tpl = document.querySelector('.c-message_actions__container');
    if (!tpl) return 'hover a message first';
    const saved = { ...state };
    const root = document.createElement('div');
    root.id = 'fe-sheet';
    root.style.cssText = 'position:fixed;inset:0;z-index:99999;overflow:auto;background:#1a1d21;color:#d1d2d3;font:13px sans-serif;padding:12px';
    const modes = opts.modes ?? ['inline', 'row'];
    for (const mode of modes) for (const n of ns) {
      const lab = document.createElement('div');
      lab.textContent = `${mode} N=${n} (box ${width}px${saved.fake ? ', + tabane buttons' : ''})`;
      lab.style.cssText = 'margin:26px 0 2px';
      const box = document.createElement('div');
      box.style.cssText = `position:relative;width:${width}px;box-sizing:border-box;padding:8px 20px;background:#222529;border-radius:6px;overflow:visible`;
      box.innerHTML = '<b>sd0cntseafam_user</b> <span style="opacity:.6">9:40 PM</span><br>tabane test @support-team @sales-team<br>second line of the same message, to see what the second bar covers<br>third line';
      const c = tpl.cloneNode(true);
      Object.assign(state, { n, mode });
      c.querySelectorAll('.tabane-fixed, .tabane-fixed-row, .tabane-fake').forEach((e) => e.remove());
      augment(c);
      c.style.setProperty('--tabane-row-max', '336px');
      c.style.display = 'block';
      box.append(c);
      root.append(lab, box);
    }
    Object.assign(state, saved);
    document.body.append(root);
    return 'sheet ok';
  }

  window.__fe = {
    set(n, mode) { Object.assign(state, { n, mode }); apply(); return JSON.stringify(state); },
    fakeButtons(on) { state.fake = on; apply(); return JSON.stringify(state); },
    sheet,
    closeSheet() { document.getElementById('fe-sheet')?.remove(); },
    state,
  };
})();
