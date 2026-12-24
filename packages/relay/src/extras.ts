// The room's rules for shared skills, lent AIs, the stuck alarm, the project tour and the drawing board.
import {DRAWING_POINTS, looksSecret, SHELF_LIMIT, SKILL_LIMIT, STROKE_LIMIT, type ExtrasMessage, type Member, type RoomState} from '@crewsync/shared';

import {handleMore} from './more';

type Tools = {newId: () => string; log: (by: string, text: string) => void};

export function handleExtras(state: RoomState, me: Member, m: ExtrasMessage, now: number, tools: Tools, isHost: boolean): string | null {
  const x = (state.extras ??= {});
  const name = (id: string) => state.members.find(p => p.id === id)?.name ?? 'Someone';
  switch (m.type) {
    case 'skill_save': {
      const secret = looksSecret(`${m.title}\n${m.text}`);
      if (secret) return `Not shared: it looks like it has ${secret} in it.`;
      const all = (x.skills ??= []);
      const old = all.find(s => s.id === m.id || s.title.toLowerCase() === m.title.toLowerCase());
      if (old) {
        if (old.by !== me.id && !isHost) return `${name(old.by)} shared that one. Give yours another name.`;
        Object.assign(old, {title: m.title, text: m.text, at: now});
        tools.log(me.id, `updated the skill "${m.title}"`);
        return null;
      }
      if (all.length >= SKILL_LIMIT) return `The room keeps ${SKILL_LIMIT} skills. Remove one first.`;
      all.push({id: tools.newId(), title: m.title, text: m.text, by: me.id, at: now});
      tools.log(me.id, `shared the skill "${m.title}"`);
      return null;
    }
    case 'skill_remove': {
      const s = x.skills?.find(k => k.id === m.id);
      if (!s) return 'That skill is gone already.';
      if (s.by !== me.id && !isHost) return 'Only whoever shared it, or the host, can remove a skill.';
      x.skills = x.skills!.filter(k => k !== s);
      tools.log(me.id, `removed the skill "${s.title}"`);
      return null;
    }
    case 'lend_start': {
      if (m.to === me.id || !state.members.some(p => p.id === m.to && !p.hasLeft)) return 'That person is not in the room.';
      x.lends = (x.lends ?? []).filter(l => l.until > now && !(l.from === me.id && l.to === m.to));
      x.lends.push({id: tools.newId(), from: me.id, to: m.to, at: now, until: now + m.minutes * 60_000});
      tools.log(me.id, `lent their AI to ${name(m.to)} for ${m.minutes} minutes`);
      return null;
    }
    case 'lend_stop': {
      const l = x.lends?.find(k => k.id === m.id);
      if (!l) return null; // it ended by itself a moment ago
      if (l.from !== me.id && l.to !== me.id) return 'Only the two of them can end that.';
      x.lends = x.lends!.filter(k => k !== l);
      tools.log(me.id, l.from === me.id ? `took their AI back from ${name(l.to)}` : `gave ${name(l.from)}'s AI back`);
      return null;
    }
    case 'ai_stuck':
      if (!looksSecret(m.text)) me.stuck = {text: m.text, at: now};
      return null;
    case 'ai_unstuck':
      delete me.stuck;
      return null;
    case 'tour_save': {
      const secret = looksSecret(m.text);
      if (secret) return `Not saved: it looks like it has ${secret} in it.`;
      x.tour = {text: m.text, by: me.id, at: now};
      tools.log(me.id, 'wrote the project tour');
      return null;
    }
    case 'tour_clear':
      if (x.tour && x.tour.by !== me.id && !isHost) return 'Only whoever wrote the tour, or the host, can remove it.';
      delete x.tour;
      return null;
    case 'draw_add': {
      if (m.stroke.text && looksSecret(m.stroke.text)) return 'Not drawn: that text looks like a key or a password.';
      const all = (x.drawing ??= []);
      if (all.length >= STROKE_LIMIT || all.reduce((n, s) => n + s.points.length, 0) + m.stroke.points.length > DRAWING_POINTS) return 'The drawing board is full. Clear it to draw more.';
      all.push({...m.stroke, id: tools.newId(), by: me.id});
      return null;
    }
    case 'draw_undo': {
      const i = (x.drawing ?? []).findLastIndex(s => s.by === me.id);
      if (i >= 0) x.drawing!.splice(i, 1);
      return null;
    }
    case 'draw_clear':
      if (!x.drawing?.length) return null;
      x.drawing = [];
      tools.log(me.id, 'cleared the drawing board');
      return null;
    case 'shelf_add': {
      if (looksSecret(m.name)) return 'Not added: that name looks like a key or a password.';
      const all = (x.shelf ??= []);
      const old = all.find(s => s.id === m.id);
      if (old) {
        if (old.by !== me.id && !isHost) return `That image is on the shelf already, as "${old.name}".`;
        old.name = m.name;
        return null;
      }
      if (all.length >= SHELF_LIMIT) return `The shelf holds ${SHELF_LIMIT} images. Remove one first.`;
      all.push({id: m.id, name: m.name, by: me.id, at: now});
      tools.log(me.id, `put "${m.name}" on the image shelf`);
      return null;
    }
    case 'shelf_remove': {
      const s = x.shelf?.find(k => k.id === m.id);
      if (!s) return null;
      if (s.by !== me.id && !isHost) return 'Only whoever put it there, or the host, can remove an image.';
      x.shelf = x.shelf!.filter(k => k !== s);
      tools.log(me.id, `took "${s.name}" off the image shelf`);
      return null;
    }
    default:
      return handleMore(state, me, m, now, tools, isHost);
  }
}

/** Someone left: their loans end with them. */
export function endLends(state: RoomState, id: string) {
  if (state.extras?.lends) state.extras.lends = state.extras.lends.filter(l => l.from !== id && l.to !== id);
}
