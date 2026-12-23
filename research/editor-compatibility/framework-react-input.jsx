import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';

function ControlledInput() {
  const [value,setValue] = useState('');
  const [submissions,setSubmissions] = useState(0);
  return <>
    <form onSubmit={event=>{event.preventDefault();setSubmissions(n=>n+1);}}>
      <input id="editor" name="message" value={value}
        onChange={event=>setValue(event.target.value)} />
    </form>
    <output>{value}</output>
    <div id="submitted-count">{submissions}</div>
  </>;
}

createRoot(document.querySelector('#mount')).render(<ControlledInput />);
