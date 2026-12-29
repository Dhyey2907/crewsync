// The same street, with the one switch that matters.
import {Switch} from '@astryxdesign/core/Switch';
import {useState} from 'react';
import {Line, Street} from './Street';

export function Sharing() {
  const [on, setOn] = useState(true);
  return (
    <div className="sharing">
      <Street ana={on} ben className="street-small"><Line tags={on ? [{file: 'costs.mjs', who: 'ana'}, {file: 'style.css', who: 'ben'}] : [{file: 'style.css', who: 'ben'}]} /></Street>
      <div className="sharing-ctl"><Switch label="Share this project with the room" value={on} onChange={setOn} /><p role="status">{on ? 'Ben sees your task, your claims and your messages.' : 'Nothing leaves your laptop. Ben sees your window go dark.'}</p></div>
    </div>
  );
}
