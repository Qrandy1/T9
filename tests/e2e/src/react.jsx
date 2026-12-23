import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';

function ControlledField() {
  const [value, setValue] = useState('');
  return <>
    <form><textarea id="editor" name="message" value={value} onChange={event => setValue(event.target.value)} /></form>
    <output>{value}</output>
  </>;
}

createRoot(document.querySelector('#mount')).render(<ControlledField />);
