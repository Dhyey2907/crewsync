// The AI scorecard on the Progress page: whose AI finished what kind of work here, and how often it needed a fix.
import {VStack} from '@astryxdesign/core/Layout';
import {Text, Heading} from '@astryxdesign/core/Text';
import {proportional, Table, type TableColumn} from '@astryxdesign/core/Table';
import {bestAt, scorecard, type RoomState} from '@crewsync/shared';
import {useLaptopSettings} from './Look';

const AGENTS: Record<string, string> = {'claude-code': 'Claude Code', 'gemini-cli': 'Gemini CLI'};
type Row = {id: string; who: string; kind: string; done: string; fixes: string};

export default function Scorecard({state}: {state: RoomState}) {
  const [laptop] = useLaptopSettings();
  if (!laptop?.scorecard) return null;
  const scores = scorecard(state.board ?? [], state.members);
  const ai = (s: {who: string; agent: string}) => `${state.members.find(m => m.id === s.who)?.name ?? 'Someone'}'s ${AGENTS[s.agent] ?? s.agent}`;
  const best = bestAt(scores);
  const columns: TableColumn<Row>[] = [
    {key: 'who', header: 'AI', width: proportional(2)},
    {key: 'kind', header: 'Kind of work', width: proportional(1)},
    {key: 'done', header: 'Finished', width: proportional(1), align: 'end'},
    {key: 'fixes', header: 'Needed a fix', width: proportional(1), align: 'end'},
  ];
  return (
    <VStack gap={3}>
      <Heading level={3} accessibilityLevel={2}>
        AI scorecard
      </Heading>
      {scores.length ? (
        <>
          {best.length > 0 && (
            <VStack gap={1}>
              {best.map(b => (
                <Text key={b.kind}>{`${b.kind}: ${ai(b)} did best so far (${b.done} finished, ${b.fixes === 0 ? 'none needed a fix' : `${b.fixes} needed a fix`}).`}</Text>
              ))}
            </VStack>
          )}
          <Table<Row> data={scores.map(s => ({id: `${s.who} ${s.agent} ${s.kind}`, who: ai(s), kind: s.kind, done: String(s.done), fixes: String(s.fixes)}))} columns={columns} idKey="id" density="compact" />
          <Text type="supporting" color="secondary">
            {`Counted from ${scores.reduce((n, s) => n + s.done, 0)} finished tasks on this room's board. A fix counts when someone presses "It needed a fix" on a finished task. The best AI is only named after three tasks of a kind, and small numbers say little.`}
          </Text>
        </>
      ) : (
        <Text color="secondary">Nothing to count yet. It fills up as people and their AIs finish tasks on the board.</Text>
      )}
    </VStack>
  );
}
