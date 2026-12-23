'use strict';

// Model the extension-owned display window in legacy Node VM fixtures. This is
// deliberately not a production fallback and never puts the projected text in
// the host DOM. Tests asserting what the user sees read visualText(node), while
// privacy/security tests must inspect the real DOM (and use actual browsers).
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const displays = new WeakMap();
const installed = new WeakSet();
const ORIGIN = 'moz-extension://t9-fixture';

class MockPort {
  constructor() { this.onmessage = null; this.listeners = new Set(); this.closed = false; this.peer = null; }
  addEventListener(type, cb) { if (type === 'message') this.listeners.add(cb); }
  removeEventListener(type, cb) { if (type === 'message') this.listeners.delete(cb); }
  start() {}
  close() { this.closed = true; }
  postMessage(data) {
    if (this.closed || !this.peer || this.peer.closed) return;
    // Synchronous delivery for deterministic legacy fixture behavior; the
    // real-browser tests exercise asynchronous handshake/load ordering.
    const event = { data: JSON.parse(JSON.stringify(data)) };
    if (typeof this.peer.onmessage === 'function') this.peer.onmessage(event);
    for (const listener of this.peer.listeners) listener(event);
  }
}
class MockMessageChannel {
  constructor() { this.port1 = new MockPort(); this.port2 = new MockPort(); this.port1.peer = this.port2; this.port2.peer = this.port1; }
}

function installMockPrivateDisplay(sandbox) {
  const doc = sandbox && sandbox.document;
  if (!doc || installed.has(doc)) return;
  installed.add(doc);
  const model = { labels: new Map(), frame: null, rev: null, blocked: false };
  displays.set(doc, model);
  sandbox.MessageChannel = MockMessageChannel;
  const win = sandbox.window || sandbox;
  win.MessageChannel = MockMessageChannel;
  const runtime = sandbox.chrome && sandbox.chrome.runtime;
  if (runtime) {
    const original = runtime.getURL;
    runtime.getURL = function(rel) {
      if (rel === 'privacy-display.html') return `${ORIGIN}/privacy-display.html`;
      return original ? original.call(this, rel) : rel;
    };
  }
  const originalCreate = doc.createElement.bind(doc);
  doc.createElement = function(tag) {
    const node = originalCreate(tag);
    const t = String(tag).toLowerCase();
    // Native Element.children is a live collection of element children. The
    // protected-view gate checks that the actual active list row was painted.
    if (!('children' in node)) Object.defineProperty(node, 'children', {
      get() { return Array.from(this.childNodes || []).filter(child => child.nodeType === 1); }
    });
    // Several older fixture classes predate removeAttribute; the real DOM
    // always supplies it. Preserve their own attribute storage semantics.
    if (typeof node.removeAttribute !== 'function') {
      node.removeAttribute = function(name) {
        const key = String(name).toLowerCase();
        if (this.attributes && typeof this.attributes.delete === 'function') this.attributes.delete(key);
        if (this._attrs) delete this._attrs[key];
        if (key.startsWith('data-') && this.dataset) delete this.dataset[key.slice(5).replace(/-([a-z])/g, (_,c) => c.toUpperCase())];
      };
    }
    if (t === 'canvas' && !node.getContext) {
      node.getContext = () => ({ font: '', measureText: text => ({ width: String(text).length * 7 }) });
    }
    if (t !== 'iframe') return node;
    let bound = false, listener = null, loadScheduled = false;
    const oldAdd = node.addEventListener.bind(node);
    node.addEventListener = function(type, cb, options) {
      oldAdd(type, cb, options);
      if (type === 'load') {
        listener = cb;
        if (!loadScheduled) {
          loadScheduled = true;
          // A real frame sends load after attachment; mimic it once mounted.
          queueMicrotask(() => { if (node.parentNode && listener) listener.call(node, { type: 'load', target: node, isTrusted: true }); });
        }
      }
    };
    node.contentWindow = {
      postMessage(message, origin, ports) {
        if (model.blocked || bound || origin !== ORIGIN || !message || message.kind !== 't9-protected-view-bind' || !ports || ports.length !== 1) return;
        bound = true;
        const port = ports[0];
        model.frame = node;
        model.labels = new Map();
        model.rev = null;
        // Execute the actual extension-origin renderer in a separate realm.
        // Its tiny DOM is intentionally disconnected from the host fixture.
        const make = () => ({ attrs: {}, children: [], style: {}, textContent: '',
          setAttribute(k,v) { this.attrs[k] = String(v); },
          appendChild(child) { this.children.push(child); }
        });
        const view = make();
        view.replaceChildren = fragment => {
          view.children = fragment.children.slice();
          model.labels = new Map();
          for (const clip of view.children) {
            for (const span of clip.children) {
              model.labels.set(String(span.attrs['data-t9-private-slot']), span.textContent);
            }
          }
        };
        const announcement = make();
        const parent = {};
        const bindListeners = new Set();
        const childWindow = {
          addEventListener(type, cb) { if (type === 'message') bindListeners.add(cb); },
          removeEventListener(type, cb) { if (type === 'message') bindListeners.delete(cb); }
        };
        const childDocument = {
          getElementById(id) { return id === 't9-private-view' ? view : announcement; },
          createElement: make,
          createDocumentFragment: make
        };
        const renderer = fs.readFileSync(path.resolve(__dirname, '../../privacy-display.js'), 'utf8');
        vm.runInNewContext(renderer, { window: childWindow, parent, document: childDocument });
        for (const cb of [...bindListeners]) cb({source: parent, data: message, ports: [port]});
      }
    };
    return node;
  };
}

function visualText(node) {
  if (!node) return '';
  // The slot IDs are public; their mapped text lives only in the simulated
  // extension frame. We do not set textContent or attributes on the host node.
  const model = displays.get(node.ownerDocument);
  const slot = typeof node.getAttribute === 'function' && node.getAttribute('data-t9-private-slot');
  if (slot !== null && slot !== false && slot !== undefined) {
    // A disconnected or hidden display cannot contribute visible text, even
    // if the renderer last acknowledged some labels. Do not treat blank host
    // placeholders as rendered candidates.
    return model && model.frame && model.frame.isConnected && model.frame.style.visibility === 'visible'
      ? model.labels.get(String(slot)) || '' : '';
  }
  if (node.childNodes && node.childNodes.length) return Array.from(node.childNodes, visualText).join('');
  return String(node.textContent || '');
}

function setMockPrivateDisplayBlocked(doc, blocked) {
  const model = displays.get(doc);
  if (!model) throw new Error('No mocked extension display is installed');
  model.blocked = Boolean(blocked);
}

module.exports = {installMockPrivateDisplay, visualText, setMockPrivateDisplayBlocked};
