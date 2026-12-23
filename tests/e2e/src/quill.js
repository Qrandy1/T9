import Quill from 'quill';
import 'quill/dist/quill.core.css';

const editor = new Quill('#mount', {modules: {toolbar: false}});
editor.root.id = 'editor';
window.readQuill = () => {
  const selection = editor.getSelection();
  return {
    text: editor.getText(),
    delta: editor.getContents().ops,
    start: selection?.index,
    end: selection && selection.index + selection.length
  };
};
