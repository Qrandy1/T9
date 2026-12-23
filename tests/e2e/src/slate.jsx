import React from 'react';
import {createRoot} from 'react-dom/client';
import {createEditor, Node} from 'slate';
import {withHistory} from 'slate-history';
import {Slate, Editable, withReact} from 'slate-react';

const editor = withReact(withHistory(createEditor()));
const initialValue = [{type: 'paragraph', children: [{text: ''}]}];
let submitted = JSON.stringify(initialValue);
window.readSlateSelection = () => editor.selection && [editor.selection.anchor.offset, editor.selection.focus.offset];
window.readSlate = () => ({
  dom: document.querySelector('#editor').textContent.replace(/\uFEFF/g, ''),
  model: Node.string(editor),
  serialized: JSON.parse(submitted).map(Node.string).join(''),
  undo: editor.history.undos.length,
  redo: editor.history.redos.length
});
createRoot(document.querySelector('#mount')).render(
  <Slate editor={editor} initialValue={initialValue} onChange={value => { submitted = JSON.stringify(value); }}>
    <Editable id="editor" />
  </Slate>
);
