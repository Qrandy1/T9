'use strict';

// Display-only extension-origin document. No extension APIs, network, HTML
// injection or messages back to the page. A hostile parent can race the first
// port (denial of service), but cannot obtain the content script's private port.
(() => {
  const view = document.getElementById('t9-private-view');
  const announcement = document.getElementById('t9-private-announcement');
  const number = (v, min = -100000, max = 100000) =>
    Math.min(max, Math.max(min, Number.isFinite(v) ? v : 0));
  const string = (v, max = 256) => typeof v === 'string' ? v.slice(0, max) : '';
  const px = v => `${number(v)}px`;
  const setRect = (el, left, top, width, height) => {
    el.style.left = px(left);
    el.style.top = px(top);
    el.style.width = px(number(width, 0));
    el.style.height = px(number(height, 0));
  };
  let bound = false;
  let revision = -1;
  let serial = -1;
  function bind(event) {
    if (bound || event.source !== parent || !event.data ||
        event.data.kind !== 't9-protected-view-bind' || event.ports.length !== 1) return;
    bound = true;
    window.removeEventListener('message', bind);
    const port = event.ports[0];
    port.onmessage = ({ data }) => {
      if (!data || data.kind !== 'paint' || !Number.isSafeInteger(data.revision) ||
          data.revision < revision || !Number.isSafeInteger(data.serial) || data.serial <= serial || !Array.isArray(data.labels)) return;
      revision = data.revision;
      serial = data.serial;
      const fragment = document.createDocumentFragment();
      for (const label of data.labels.slice(0, 64)) {
        if (!label || !Number.isSafeInteger(label.slot) || typeof label.text !== 'string') continue;
        const clip = document.createElement('div');
        clip.className = 't9-private-clip';
        setRect(clip, label.clipLeft, label.clipTop, label.clipWidth, label.clipHeight);
        const span = document.createElement('span');
        span.className = 't9-private-text';
        span.setAttribute('data-t9-private-slot', String(label.slot));
        setRect(span, label.left - label.clipLeft, label.top - label.clipTop, label.width, label.height);
        span.textContent = label.text.slice(0, 10000);
        // Assign individual typed CSS properties, never cssText/HTML/URLs.
        span.style.fontFamily = string(label.fontFamily);
        span.style.fontSize = px(number(label.fontSize, 1, 200));
        span.style.fontWeight = string(label.fontWeight, 16);
        span.style.fontStyle = string(label.fontStyle, 20);
        span.style.lineHeight = px(number(label.lineHeight, 1, 400));
        span.style.letterSpacing = px(number(label.letterSpacing, -20, 100));
        span.style.wordSpacing = px(number(label.wordSpacing, -20, 100));
        span.style.whiteSpace = label.multiline ? 'pre-wrap' : 'pre';
        span.style.color = string(label.color, 80);
        span.style.opacity = String(number(label.opacity, 0, 1));
        span.style.textAlign = ['left','right','center','start','end'].includes(label.textAlign) ? label.textAlign : 'left';
        span.style.direction = label.direction === 'rtl' ? 'rtl' : 'ltr';
        if (label.arrow === true) span.setAttribute('data-arrow', 'true');
        clip.appendChild(span);
        fragment.appendChild(clip);
      }
      view.replaceChildren(fragment);
      const active = string(data.announcement, 10000);
      if (announcement.textContent !== active) announcement.textContent = active;
      view.setAttribute('data-t9-privacy-revision', String(revision));
      port.postMessage({ kind: 'painted', revision, serial });
    };
    port.start();
    port.postMessage({ kind: 'ready' });
  }
  window.addEventListener('message', bind);
})();
