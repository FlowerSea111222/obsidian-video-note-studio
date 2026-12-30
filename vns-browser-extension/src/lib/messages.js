/** C2: unified message protocol registry. Background handlers, popup, editor and
 *  options all exchange the message types registered here, so a typo or a
 *  renamed message fails fast instead of silently falling through to "未能识别".
 */
export const MSG = Object.freeze({
  CLIP_OPEN: "vns.clip.open",
  CLIP_PAGE: "vns.clipPage",
  CLIP_ALL_TABS: "vns.clipAllTabs",
  PICK_ELEMENT: "vns.pickElement",
  CLIP_LINK: "vns.clip.link",
  CLIP_IMAGE: "vns.clip.image",
  PICKER_START: "vns.picker.start",
  PICKER_CANCEL: "vns.picker.cancel",
  CLIP_ALL: "vns.clip.all",
  CLIP_ALL_STATE: "vns.clip.all.state",
  CLIP_ALL_CANCEL: "vns.clip.all.cancel",
  CLIP_ALL_RETRY: "vns.clip.all.retry",
  HL_TOGGLE: "vns.highlights.toggle",
  HL_READ: "vns.highlights.read",
  HL_ADD: "vns.highlights.add",
  HL_DELETE: "vns.highlights.delete",
  HL_CLEAR: "vns.highlights.clear",
  HL_REFRESH: "vns.highlights.refresh",
  HL_LIST: "vns.highlights.list",
  HL_PICKER: "vns.highlights.picker",
  HL_PASTE: "vns.highlights.paste",
  IMAGE_CANDIDATES: "vns.images.candidates",
  IMAGE_COPY: "vns.images.copy",
  LINK_COPY: "vns.links.copy",
  COMMANDS_LIST: "vns.commands.list",
  BRIDGE_STATUS: "vns.bridge.status",
  BRIDGE_PAIR: "vns.bridge.pair",
  BRIDGE_DISCONNECT: "vns.bridge.disconnect",
  PING: "vns.ping",
  POPPY_RESULT: "vns.popup.result",
});

/** All known message types as a Set, used by tests and diagnostics. */
export const MESSAGE_TYPES = Object.freeze(Object.values(MSG));

/** Validate an incoming message: must be a plain object with a registered type. */
export function validateMessage(msg) {
  if (!msg || typeof msg !== "object") return { ok: false, error: "Invalid message" };
  if (typeof msg.type !== "string" || !msg.type) return { ok: false, error: "Message type must be a non-empty string" };
  if (!MESSAGE_TYPES.includes(msg.type)) return { ok: false, error: "Unknown message type: " + msg.type, code: "UNKNOWN_TYPE" };
  return { ok: true, type: msg.type };
}
