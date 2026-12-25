// Claimed files: who holds what, for how long. You can release your own.
import {useEffect, useState} from 'react';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {List, ListItem} from '@astryxdesign/core/List';
import type {ClientMessage, RoomState} from '@crewsync/shared';

export default function ClaimsPanel(props: {
  state: RoomState | null;
  myId: string | undefined;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
}) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);
  const claims = (props.state?.claims ?? []).filter(c => c.expiresAt > now);
  const name = (id: string) => props.state?.members.find(m => m.id === id)?.name ?? id;

  if (!claims.length) {
    return <EmptyState title="No files are claimed" description="An AI claims a file when it starts editing it, so nobody else edits it at the same time. You see it here by itself." />;
  }
  return (
    <VStack gap={2}>
      <List density="compact">
        {claims.map(c => {
          const mine = c.owner === props.myId;
          const mins = Math.max(1, Math.round((c.expiresAt - now) / 60_000));
          return (
            <ListItem
              key={c.path}
              label={<Text type="code">{c.path}</Text>}
              description={`${mine ? 'You' : name(c.owner)} · ${c.reason} · ${mins} min left`}
              endContent={
                mine ? (
                  <Button
                    label="Release"
                    size="sm"
                    variant="ghost"
                    isDisabled={!props.canSend}
                    onClick={() => props.send({type: 'release', paths: [c.path]})}
                  />
                ) : undefined
              }
            />
          );
        })}
      </List>
    </VStack>
  );
}
