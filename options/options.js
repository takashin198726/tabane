import { MAX_FIXED_EMOJI, formatFixedEmoji, parseFixedEmoji } from '../src/lib/fixed-emoji.js';
import { daysSince, parseDirectory } from '../src/lib/mention-groups.js';
import { MESSAGE_BUTTONS } from '../src/lib/message-buttons.js';
import { NOISE_RULES } from '../src/lib/noise.js';
import { watchRosterSources } from '../src/lib/roster-sources.js';
import { loadSettings, saveSettings } from '../src/lib/settings.js';

const getPath = (obj, path) => path.split('.').reduce((o, key) => o?.[key], obj);
const setPath = (obj, path, value) => {
  const keys = path.split('.');
  const last = keys.pop();
  keys.reduce((o, key) => (o[key] ??= {}), obj)[last] = value;
};

// One checkbox per entry ({ id, label }) of a registry, stored under `${prefix}.${id}`.
function renderToggles(containerId, prefix, entries, className = '') {
  const container = document.getElementById(containerId);
  for (const entry of entries) {
    const label = document.createElement('label');
    label.className = className;
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.dataset.path = `${prefix}.${entry.id}`;
    label.append(input, ` ${entry.label}`);
    container.append(label);
  }
}

function fill(settings) {
  for (const el of document.querySelectorAll('[data-path]')) {
    const value = getPath(settings, el.dataset.path);
    if (el.type === 'checkbox') {
      el.checked = value === true;
    } else {
      el.value = String(value);
    }
  }
  document.getElementById('noise-fieldset').disabled = !settings.noise.enabled;
  renderFixedEmojiStatus(settings);
}

// What the last edit of the list left out; the saved text no longer shows it.
let droppedFixedEmoji = { ignored: [], truncated: 0 };

function renderFixedEmojiStatus(settings) {
  const { names } = parseFixedEmoji(settings.fixedEmoji.emoji);
  const { ignored, truncated } = droppedFixedEmoji;
  const notes = [`${names.length} / ${MAX_FIXED_EMOJI} 個`];
  if (names.length === 0) {
    notes.push('空のあいだは何も表示しません');
  }
  // Typed but not switched on: nothing shows on the toolbar, and the page would otherwise only say "N / 10".
  const off = names.length > 0 && settings.fixedEmoji.enabled !== true;
  if (off) {
    notes.push('いまは OFF のため表示されません。上のチェックを入れると表示されます');
  }
  if (truncated > 0) {
    notes.push(`${MAX_FIXED_EMOJI} 個を超えた ${truncated} 個は使いません`);
  }
  if (ignored.length > 0) {
    notes.push(`読み取れず外した: ${ignored.join(' ')}`);
  }
  const status = document.getElementById('fixed-emoji-status');
  status.textContent = notes.join('。');
  status.toggleAttribute('data-off', off); // darker and bold in the CSS, besides the words

}

async function onChange(event) {
  const el = event.target;
  if (!el.dataset.path) {
    return;
  }
  const settings = await loadSettings();
  let value = el.type === 'checkbox' ? el.checked : el.dataset.type === 'number' ? Number(el.value) : el.value;
  if (el.dataset.path === 'fixedEmoji.emoji') {
    // Saved as the names it reads as, at most MAX_FIXED_EMOJI of them.
    const parsed = parseFixedEmoji(value);
    droppedFixedEmoji = { ignored: parsed.ignored, truncated: parsed.truncated };
    value = formatFixedEmoji(parsed.names);
  }
  setPath(settings, el.dataset.path, value);
  await saveSettings(settings);
  fill(settings);
}

async function renderDirectoryStatus() {
  const status = document.getElementById('mention-groups-status');
  let workspaces = [];
  try {
    const response = await fetch('../data/usergroups.json', { cache: 'no-store' });
    workspaces = Object.values(parseDirectory(await response.json()).workspaces);
  } catch {
    workspaces = [];
  }
  if (workspaces.length === 0) {
    status.textContent = '対応表がまだありません。スクリプトを実行するまで、メンションをクリックしても何も起きません。';
    return;
  }
  status.textContent = workspaces
    .map(({ name, groups, fetchedAt, enterpriseId, channels }) => {
      const days = daysSince(fetchedAt);
      const age = days === null ? '取得日不明' : days === 0 ? '今日取得' : `${days} 日前に取得`;
      // In an Enterprise org, groups are offered only in the channels the workspace lists.
      const coverage = enterpriseId ? (channels ? `、${channels.length} チャンネル` : '、チャンネル一覧なし: 取り直すまで候補は出ません') : '';
      return `${name || '（名前なし）'}: ${groups.length} グループ${coverage}（${age}）`;
    })
    .join(' / ');
}

// loaded: [{ source, store, error? }] as loadRosterSources answers.
function renderRosters(loaded) {
  const list = document.getElementById('rosters');
  list.replaceChildren();
  for (const { source, store, error } of loaded) {
    if (error) {
      const item = document.createElement('li');
      item.textContent = `${source.label || '保存した'}名簿を読み込めませんでした。`;
      list.append(item);
      console.warn(`[tabane] could not load the rosters (${source.id}):`, error);
      continue;
    }
    for (const [workspaceId, rosters] of Object.entries(store.workspaces)) {
      for (const roster of rosters) {
        const item = document.createElement('li');
        const name = document.createElement('strong');
        name.textContent = roster.name;
        const workspace = document.createElement('code');
        workspace.textContent = workspaceId;
        const members = document.createElement('span');
        members.className = 'members';
        members.textContent = `${roster.members.length} 人: ${roster.members.map((member) => member.label).join(' ')}`;
        members.title = members.textContent;
        item.append(name, workspace, members);
        if (source.label) {
          const origin = document.createElement('span');
          origin.className = 'origin';
          origin.textContent = source.label;
          item.append(origin);
        }
        if (source.remove) {
          const remove = document.createElement('button');
          remove.type = 'button';
          remove.textContent = '削除';
          remove.setAttribute('aria-label', `名簿「${roster.name}」を削除`);
          remove.addEventListener('click', async () => {
            if (!window.confirm(`名簿「${roster.name}」（${roster.members.length} 人）を削除します。元に戻せません。`)) {
              return;
            }
            try {
              await source.remove(workspaceId, roster.name);
            } catch (error) {
              members.textContent = '削除できませんでした。';
              console.warn(`[tabane] could not delete the roster (${source.id}):`, error);
            }
          });
          item.append(remove);
        }
        list.append(item);
      }
    }
  }
}

renderToggles('message-buttons', 'messageButtons', MESSAGE_BUTTONS);
renderToggles('noise-rules', 'noise.rules', NOISE_RULES, 'sub');
renderDirectoryStatus();
// Not awaited: the settings below must not wait for the rosters.
const refreshRosters = watchRosterSources(renderRosters);
refreshRosters();
fill(await loadSettings());
document.addEventListener('change', onChange);
