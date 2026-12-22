// Minimal DOM morph: patch existing nodes toward new markup so focus, scroll and
// in-progress input survive re-renders. Elements with id or data-key are matched by key.

let liveInput = null; // element currently receiving input events (e.g. a dragged slider)
export function markLiveInput(el) {
  liveInput = el;
}

const keyOf = (n) => (n.nodeType === 1 ? n.getAttribute('data-key') || n.id || null : null);

export function morph(root, markup) {
  const tpl = document.createElement('template');
  tpl.innerHTML = markup;
  morphChildren(root, tpl.content);
}

function morphChildren(from, to) {
  const keyed = new Map();
  for (let c = from.firstChild; c; c = c.nextSibling) {
    const k = keyOf(c);
    if (k) keyed.set(k, c);
  }
  let cursor = from.firstChild;
  for (let toChild = to.firstChild; toChild; toChild = toChild.nextSibling) {
    const k = keyOf(toChild);
    let match = null;
    if (k) {
      match = keyed.get(k) || null;
      if (match && match.nodeName !== toChild.nodeName) match = null;
      if (match) keyed.delete(k);
    } else if (cursor && !keyOf(cursor) && cursor.nodeType === toChild.nodeType && cursor.nodeName === toChild.nodeName) {
      match = cursor;
    }
    if (match) {
      if (match === cursor) cursor = cursor.nextSibling;
      else from.insertBefore(match, cursor);
      morphNode(match, toChild);
    } else {
      from.insertBefore(document.importNode(toChild, true), cursor);
    }
  }
  while (cursor) {
    const next = cursor.nextSibling;
    from.removeChild(cursor);
    cursor = next;
  }
}

function morphNode(from, to) {
  if (from.nodeType === 3 || from.nodeType === 8) {
    if (from.nodeValue !== to.nodeValue) from.nodeValue = to.nodeValue;
    return;
  }
  if (from.nodeType !== 1) return;
  // Opaque regions (e.g. the live race scene while playing) manage themselves.
  if (from.hasAttribute('data-opaque') && to.hasAttribute('data-opaque') && from.getAttribute('data-opaque') === to.getAttribute('data-opaque')) {
    syncAttrs(from, to);
    return;
  }
  syncAttrs(from, to);
  const tag = from.nodeName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
    syncValue(from, to);
    if (tag !== 'SELECT') return;
  }
  morphChildren(from, to);
  if (tag === 'SELECT') syncValue(from, to);
}

function syncAttrs(from, to) {
  const toAttrs = to.attributes;
  for (let i = from.attributes.length - 1; i >= 0; i--) {
    const name = from.attributes[i].name;
    if (!to.hasAttribute(name)) from.removeAttribute(name);
  }
  for (let i = 0; i < toAttrs.length; i++) {
    const { name, value } = toAttrs[i];
    if (from.getAttribute(name) !== value) from.setAttribute(name, value);
  }
}

function syncValue(from, to) {
  const busy = from === document.activeElement || from === liveInput;
  const type = from.type;
  if (type === 'checkbox' || type === 'radio') {
    from.checked = to.hasAttribute('checked');
    return;
  }
  if (busy || type === "file") return;
  if (from.nodeName === 'SELECT') {
    const sel = to.querySelector('option[selected]');
    if (sel) from.value = sel.getAttribute('value') ?? sel.textContent;
    return;
  }
  const v = from.nodeName === 'TEXTAREA' ? to.textContent : to.getAttribute('value') ?? '';
  if (from.value !== v) from.value = v;
}
