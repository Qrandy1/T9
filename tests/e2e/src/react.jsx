import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';

function ControlledField() {
  const [value, setValue] = useState('');
  return <>
    <textarea id="editor" value={value} onChange={event => setValue(event.target.value)} />
    <output>{value}</output>
  </>;
}

createRoot(document.querySelector('#mount')).render(<ControlledField />);
