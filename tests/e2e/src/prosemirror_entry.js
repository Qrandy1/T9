import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { schema } from 'prosemirror-schema-basic';
import { history, undo, redo } from 'prosemirror-history';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap } from 'prosemirror-commands';

const mount = document.getElementById('editor-mount');
const state = EditorState.create({
  schema,
  plugins: [
    history(),
    keymap({
      'Mod-z': undo,
      'Mod-y': redo,
      'Shift-Mod-z': redo
    }),
    keymap(baseKeymap)
  ]
});

const view = new EditorView(mount, { state });
view.dom.id = 'editor';
view.dom.setAttribute('data-testid', 'prosemirror-editor');
window.__pmView = view;
window.__pmReady = true;

import { DOMParser } from 'prosemirror-model';
window.setDocument = html => {
  const box = document.createElement('div');
  box.innerHTML = html;
  const doc = DOMParser.fromSchema(schema).parse(box);
  view.dispatch(view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content));
};
