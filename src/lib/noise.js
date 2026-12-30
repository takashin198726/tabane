// Which banners to hide: trials, upsells and hints, told apart by class names and wording, so
// that new promotions are caught without a code change. Pure; no DOM access.

// Containers that are noise whatever they say.
const STRONG_CLASS = /upsell|trial|promo|nux|nudge|marketing|premium/i;
// Containers that are noise only when they also carry noise wording.
const CONTAINER_CLASS = /banner|upsell|trial|promo|nux|nudge|toast|callout|announcement|notice/i;
const UPSELL_TEXT =
  /トライアル|アップグレード|有料プラン|プランを|無料で試|試してみ|Slack AI|Agentforce|Pro プラン|Business\+|upgrade|free trial|try .{0,20}free|premium/i;
const HINT_TEXT = /通知を受け取りたい|通知を有効|ドラッグ＆ドロップします|Drag and drop important|enable notifications|turn on notifications/i;

// Returns 'upsell' | 'hint' | null for an element described by its class list and text.
export function classifyNoise({ className, text }) {
  const cls = className ?? '';
  if (STRONG_CLASS.test(cls)) {
    return 'upsell';
  }
  if (!CONTAINER_CLASS.test(cls)) {
    return null;
  }
  const body = text ?? '';
  if (UPSELL_TEXT.test(body)) {
    return 'upsell';
  }
  if (HINT_TEXT.test(body)) {
    return 'hint';
  }
  return null;
}
