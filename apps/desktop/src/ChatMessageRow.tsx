// One chat message: who, when, the text, its reactions and its replies, and what you can do with it.
import {aiProgress} from './aiTalk';
import {PictureOr} from './Pictures';
import {FileOr} from './ChatFiles';
import LinkCard from './LinkCard';
import {firstLink} from './links';
import {HStack, VStack} from '@astryxdesign/core/Layout';
import {Text} from '@astryxdesign/core/Text';
import {Button} from '@astryxdesign/core/Button';
import {ToggleButton} from '@astryxdesign/core/ToggleButton';
import {ListItem} from '@astryxdesign/core/List';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {Icon} from '@astryxdesign/core/Icon';
import {CheckCircleIcon, EyeIcon, FaceSmileIcon, HandThumbUpIcon, HeartIcon, QuestionMarkCircleIcon} from '@heroicons/react/24/outline';
import {REACTIONS, type ChatMessage, type ClientMessage, type Member, type Reaction, type RoomState} from '@crewsync/shared';
import {usePref} from './chatPrefs';
import {MentionText} from './Mentions';
import {CrewAvatar} from './Profile';

export const time = (t: number) => new Date(t).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});

const reactionLook: Record<Reaction, {label: string; icon: typeof HeartIcon}> = {
  agree: {label: 'Agree', icon: HandThumbUpIcon},
  love: {label: 'Love it', icon: HeartIcon},
  laugh: {label: 'Funny', icon: FaceSmileIcon},
  looking: {label: 'Looking at it', icon: EyeIcon},
  done: {label: 'Done', icon: CheckCircleIcon},
  question: {label: "Don't understand", icon: QuestionMarkCircleIcon},
};

export default function ChatMessageRow(props: {
  message: ChatMessage;
  state: RoomState | null;
  myId: string | undefined;
  name: (id: string) => string;
  canSend: boolean;
  send: (m: ClientMessage) => boolean;
  /** Set in the main chat: how many replies there are, and how to open them. */
  replies?: ChatMessage[];
  onOpenThread?: () => void;
  members: Member[];
  status?: string; // the writer's status, on their newest message only
  isPinned: boolean;
  isMarked: boolean;
}) {
  const {message: c, myId, name} = props;
  const reactionsOn = usePref('reactions');
  const pinsOn = usePref('polls');
  const mine = (r: Reaction) => !!myId && !!c.reactions?.[r]?.includes(myId);
  const react = (r: Reaction) => props.send({type: 'react', id: c.id, reaction: r, on: !mine(r)});
  const shown = reactionsOn ? REACTIONS.filter(r => c.reactions?.[r]?.length) : [];
  const count = props.replies?.length ?? 0;

  // An AI's answer is what you were waiting for: shown here, not only behind "1 reply".
  const answer = props.replies?.findLast(r => r.ai);

  const actions = [
    ...(reactionsOn && props.onOpenThread ? [{label: 'Reply in a thread', onClick: props.onOpenThread}] : []),
    ...(pinsOn && !c.to ? [{label: props.isPinned ? 'Unpin' : 'Pin for everyone', isDisabled: !props.canSend, onClick: () => void props.send({type: 'pin', id: c.id, on: !props.isPinned})}] : []),
  ];
  const items = reactionsOn
    ? [
        ...actions,
        ...(actions.length ? [{type: 'divider' as const}] : []),
        ...REACTIONS.map(r => ({
          label: mine(r) ? `Take back "${reactionLook[r].label}"` : reactionLook[r].label,
          icon: <Icon icon={reactionLook[r].icon} size="sm" />,
          isDisabled: !props.canSend,
          onClick: () => react(r),
        })),
      ]
    : actions;

  return (
    <ListItem
      id={`chat-${c.id}`}
      align="start"
      isSelected={props.isMarked}
      startContent={<CrewAvatar id={c.by} name={name(c.by)} size="xsm" tooltip={false} />}
      label={
        <HStack gap={1.5} vAlign="center">
          <Text weight="semibold">{c.ai ? (c.by === myId ? 'Your AI' : `${name(c.by)}'s AI`) : name(c.by)}</Text>
          <Text type="supporting" color="secondary">
            {pinsOn && props.isPinned ? `${time(c.at)} · pinned` : time(c.at)}
          </Text>
        </HStack>
      }
      description={
        <VStack gap={1}>
          {props.status && (
            <Text type="supporting" color="secondary">
              {props.status}
            </Text>
          )}
          {c.forAi && (
            <Text type="supporting" color="secondary">
              {c.forAi === myId ? `To your AI${c.aiReceipt === 'started' ? '' : c.aiReceipt === 'asking' ? ', waiting for your OK' : c.aiReceipt ? ', not given to it' : ''}` : `To ${name(c.forAi)}'s AI, ${aiProgress(c, {members: props.members, chat: props.state?.chat}, name(c.forAi))}`}
            </Text>
          )}
          {c.to && (
            <Text type="supporting" color="secondary">
              {c.to === myId ? 'Private to you' : `Private to ${name(c.to)}`}
            </Text>
          )}
          {c.thread && props.onOpenThread && (
            <Text type="supporting" color="secondary">
              A reply in a thread
            </Text>
          )}
          <PictureOr message={c} state={props.state} myId={myId}>
            <FileOr message={c} state={props.state} myId={myId}>
              <MentionText text={c.text} members={props.members} myId={myId} />
              {firstLink(c.text) && <LinkCard text={c.text} />}
            </FileOr>
          </PictureOr>
          {shown.length > 0 && (
            <HStack gap={1} wrap="wrap">
              {shown.map(r => {
                const who = c.reactions![r]!;
                return (
                  <ToggleButton
                    key={r}
                    size="sm"
                    label={`${reactionLook[r].label}: ${who.map(name).join(', ')}`}
                    tooltip={`${reactionLook[r].label}: ${who.map(name).join(', ')}`}
                    icon={<Icon icon={reactionLook[r].icon} size="sm" />}
                    isPressed={mine(r)}
                    isDisabled={!props.canSend}
                    onPressedChange={() => react(r)}
                  >
                    {String(who.length)}
                  </ToggleButton>
                );
              })}
            </HStack>
          )}
          {answer && (
            <VStack gap={0.5} paddingInlineStart={3} style={{borderInlineStart: '2px solid var(--color-border)'}}>
              <Text type="supporting" weight="semibold">
                {answer.by === myId ? 'Your AI' : `${name(answer.by)}'s AI`}
              </Text>
              <Text maxLines={8} style={{whiteSpace: 'pre-wrap'}}>
                {answer.text}
              </Text>
            </VStack>
          )}
          {count > 0 && props.onOpenThread && (
            <HStack>
              <Button label={`${count} ${count === 1 ? 'reply' : 'replies'} · last ${time(props.replies!.at(-1)!.at)}`} size="sm" variant="ghost" onClick={props.onOpenThread} />
            </HStack>
          )}
        </VStack>
      }
      endContent={items.length ? <MoreMenu label="Message actions" size="sm" items={items} alignment="end" /> : undefined}
    />
  );
}
