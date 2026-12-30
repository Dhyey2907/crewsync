// The same two heads, with the one switch that matters.
import {Switch} from '@astryxdesign/core/Switch';
import {useState} from 'react';
import {Line, Stage} from './Heads';

export function Sharing() {
  const [on, setOn] = useState(true);
  return (
    <div className="sharing">
      <Stage className="stage-small"><Line ana={on} ben tags={on ? [{file: 'costs.mjs', who: 'ana'}, {file: 'style.css', who: 'ben'}] : [{file: 'style.css', who: 'ben'}]} /></Stage>
      <div className="sharing-ctl"><Switch label="Share this project with the room" value={on} onChange={setOn} /><p role="status">{on ? 'Ben sees your task, your claims and your messages.' : 'Nothing leaves your laptop. Ben sees you duck out of the room.'}</p></div>
    </div>
  );
}
