/**
 * MessageRow: one message of a chat, memoized. The screen above re-renders on every
 * keystroke and every streamed word; a row re-renders only when its own message changes,
 * which is what keeps typing and streaming smooth in a long chat.
 *
 * - One conversation, read like a journal: a divider at the start of each day; the user's
 *   words in ink bubbles on the right; Zoop's replies as open text across the page, its
 *   name and avatar at the start of each turn; cards (schedules, drafts, links) below them.
 * - A skill starts a chapter: its tag sits centred on a rule above the message that started
 *   it. With nothing typed, the chapter mark is the whole message.
 * - A message arriving during this session rises in; history is simply there.
 * - Under the user's messages: what was remembered from them, with Undo, and "Save to My
 *   files" for a PDF sent from this device.
 */

import { BriefCard, ReminderCard } from "@/components/chat/LifeCards";
import { WorkoutCard } from "@/components/chat/WorkoutCard";
import { OfferCard } from "@/components/chat/OfferCard";
import { ReplyText } from "@/components/chat/ReplyText";
import { RoutineResult } from "@/components/chat/RoutineResult";
import { SkillTag } from "@/components/chat/SkillTag";
import { ChatBrowserPreview } from "@/components/common/ChatBrowserPreview";
import { MascotAvatar } from "@/components/common/MascotAvatar";
import { useAgentProfile } from "@/context/AgentProfileContext";
import { AppText, Button, Card, PressableScale } from "@/components/ui";
import { makeStyles, usePalette } from '@/context/ThemeContext';
import { Hairline, Motion, Radius, continuous } from "@/constants/theme";
import type { AppAction, DraftAttachment, SavedMemory } from "@/lib/api/types";
import { formatFileSize } from "@/lib/attachments";
import { formatScheduleRule, formatTimezone } from "@/lib/formatSchedule";
import { haptic } from "@/lib/haptics";
import { visibleText } from "@/lib/skills";
import type { ChatMessage } from "@/types";
import {
    Attachment01Icon,
    Brain01Icon,
    File01Icon,
    Link02Icon,
    Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react-native";
import React, { memo } from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
    withTiming,
    type EntryExitAnimationFunction,
} from "react-native-reanimated";

// A press on a bubble waits this long before it shows, so a finger that lands on a bubble
// to scroll the thread does not make it shrink (iOS delays touches in scroll views too).
const BUBBLE_PRESS_DELAY = 100;

// Messages: iMessage's 18 pt bubbles, tight within a sender's run, apart between senders.
const BUBBLE_RADIUS = 18;

const ARRIVAL = { duration: 260, easing: Motion.easeOut };

// A sent bubble rises from the composer; a reply settles into place. Reduce Motion skips
// both (withTiming's default).
const sentEntering: EntryExitAnimationFunction = () => {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 14 }, { scale: 0.97 }] },
    animations: {
      opacity: withTiming(1, ARRIVAL),
      transform: [
        { translateY: withTiming(0, ARRIVAL) },
        { scale: withTiming(1, ARRIVAL) },
      ],
    },
  };
};
const replyEntering: EntryExitAnimationFunction = () => {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ translateY: 6 }] },
    animations: {
      opacity: withTiming(1, ARRIVAL),
      transform: [{ translateY: withTiming(0, ARRIVAL) }],
    },
  };
};

export interface MessageActions extends Record<string, (...args: never[]) => unknown> {
  onOpenMenu: (msg: ChatMessage) => void;
  onConnect: (connectUrl: string, toolName: string) => void;
  onConfirmSchedule: (messageId: string) => void;
  onEditSchedule: (messageId: string) => void;
  onCancelSchedule: (messageId: string) => void;
  onSendJobDraft: (messageId: string) => void;
  onDecideAppAction: (
    messageId: string,
    actionId: string,
    decision: "approve" | "decline",
  ) => void;
  onOpenMemory: (memoryId: string) => void;
  onUndoMemory: (messageId: string, memory: SavedMemory) => void;
  onSaveToFiles: (messageId: string, fileIndex: number) => void;
  onOpenLink: (url: string) => void;
  onOpenRoutine: (scheduleId: string) => void;
}

export interface MessageRowProps {
  msg: ChatMessage;
  /** The space above: none at the top, tight within a sender's run, wide between senders. */
  gap: "first" | "same" | "new";
  /** On a user's message: it is the first of a run in this skill. */
  showSkillTag: boolean;
  /** On a reply: Zoop opened this skill itself, so nothing above has shown it. */
  showSkillLabel: boolean;
  skillIcon?: string;
  /** The divider above this message, on the first of a day. */
  day: string | null;
  /** On a reply that starts Zoop's turn: its name and avatar above it. */
  showAuthor: boolean;
  /** Must keep its identity across renders (`useStableActions`). */
  actions: MessageActions;
}

function MessageRowBase({
  msg,
  gap,
  showSkillTag,
  showSkillLabel,
  skillIcon,
  day,
  showAuthor,
  actions,
}: MessageRowProps) {
  const styles = useStyles();
  const Colors = usePalette();
  const isUser = msg.sender === "user";
  const savable = isUser
    ? (msg.attachments ?? [])
        .map((file, fileIndex) => ({ file, index: fileIndex }))
        .filter(({ file }) => file.data || file.savedToFiles)
    : [];
  const hasCards = !isUser && hasMessageCards(msg);
  const shownText = visibleText(msg);
  // A skill sent with nothing typed: its tag is the message, with no empty bubble under it.
  const isSkillOnly =
    isUser && Boolean(msg.skill) && !shownText && !msg.attachments?.length;
  // A reply that is only a card shows no empty bubble above it. A reply still waiting for
  // its first words has no bubble either: the typing indicator stands in for it.
  const isAwaitingText = !isUser && Boolean(msg.streaming) && !msg.text;
  // A routine's result is its own kind of card, not a reply in the conversation.
  const routineRun = !isUser ? msg.scheduledRun : undefined;
  const showBubble =
    !routineRun &&
    !isAwaitingText &&
    !isSkillOnly &&
    (Boolean(msg.text || msg.attachments?.length) || !hasCards);
  const showTag = isUser
    ? Boolean(msg.skill) && (showSkillTag || isSkillOnly)
    : Boolean(msg.skill) && showSkillLabel && (showBubble || hasCards);
  const bubbleTextColor = isUser ? Colors.bubbleUserText : Colors.label;

  return (
    <View
      style={[
        styles.message,
        isUser ? styles.userMessage : styles.agentMessage,
        gap === 'same' && styles.messageSameSender,
        gap === 'new' && styles.messageNewSender,
        day !== null && gap !== 'first' && styles.messageNewDay,
      ]}>
      {day !== null ? <DayDivider label={day} time={msg.timestamp} /> : null}
      {showTag && msg.skill ? (
        <Chapter
          title={msg.skill.title}
          icon={skillIcon}
          alone={isSkillOnly}
          accessibilityLabel={`${isUser ? "Sent with" : "Using"} the skill ${msg.skill.title}`}
        />
      ) : null}
      {showAuthor && !routineRun && (showBubble || hasCards) ? <Author time={msg.timestamp} /> : null}
      {routineRun ? (
        <RoutineResult
          text={msg.text}
          time={msg.timestamp}
          onLongPress={() => {
            haptic.medium();
            actions.onOpenMenu(msg);
          }}
          onOpenRoutine={() => actions.onOpenRoutine(routineRun.scheduled_task_id)}
        />
      ) : null}
      {showBubble ? (
        <Animated.View
          entering={msg.isFresh ? (isUser ? sentEntering : replyEntering) : undefined}
          style={[styles.head, isUser ? styles.userMessage : styles.agentMessage]}>

          {showBubble ? (
            <PressableScale
              onLongPress={
                shownText
                  ? () => {
                      haptic.medium();
                      actions.onOpenMenu(msg);
                    }
                  : undefined
              }
              delayLongPress={350}
              pressedScale={isUser ? 0.98 : 1}
              hitSlop={0}
              unstable_pressDelay={BUBBLE_PRESS_DELAY}
              containerStyle={
                isUser ? styles.bubbleTouch : styles.agentBubbleTouch
              }
              style={[
                styles.bubble,
                isUser ? styles.userBubble : styles.agentBubble,
              ]}
            >
              {isUser ? (
                shownText ? (
                  <AppText color={Colors.bubbleUserText}>
                    {shownText}
                  </AppText>
                ) : null
              ) : (
                <ReplyText text={msg.text} streaming={Boolean(msg.streaming)} />
              )}

              {msg.attachments?.length ? (
                <View
                  style={[
                    styles.bubbleFiles,
                    !shownText && styles.bubbleFilesOnly,
                  ]}
                >
                  {msg.attachments.map((file, fileIndex) => (
                    <View
                      key={`${file.name}-${fileIndex}`}
                      style={styles.bubbleFile}
                    >
                      <HugeiconsIcon
                        icon={Attachment01Icon}
                        size={14}
                        color={bubbleTextColor}
                        strokeWidth={2}
                      />
                      <AppText
                        variant="subheadline"
                        color={bubbleTextColor}
                        numberOfLines={1}
                        style={styles.flexShrink}
                      >
                        {file.name}
                      </AppText>
                    </View>
                  ))}
                </View>
              ) : null}
            </PressableScale>
          ) : null}
        </Animated.View>
      ) : null}

      {hasCards ? (
        <View
          style={[
            styles.cards,
            showBubble && styles.cardsBelowBubble,
          ]}
        >
          {msg.offers?.map((offer) => (
            <OfferCard
              key={`${offer.url ?? offer.product}`}
              offer={offer}
              onOpen={actions.onOpenLink}
            />
          ))}

          {msg.connectCta ? (
            <ConnectCard
              cta={msg.connectCta}
              onConnect={actions.onConnect}
            />
          ) : null}

          {msg.browserPreview ? (
            <ChatBrowserPreview
              browserPreview={msg.browserPreview}
            />
          ) : null}

          {msg.reminder ? (
            <ReminderCard note={msg.reminder} />
          ) : null}

          {msg.workout ? <WorkoutCard note={msg.workout} /> : null}

          {msg.brief && msg.brief.follow_ups.length ? (
            <BriefCard note={msg.brief} />
          ) : null}

          {msg.scheduleProposal ? (
            <ScheduleProposalCard
              msg={msg}
              proposal={msg.scheduleProposal}
              onConfirm={() => actions.onConfirmSchedule(msg.id)}
              onEdit={() => actions.onEditSchedule(msg.id)}
              onCancel={() => actions.onCancelSchedule(msg.id)}
            />
          ) : null}

          {msg.jobApplicationDraft ? (
            <JobDraftCard
              msg={msg}
              draft={msg.jobApplicationDraft}
              onSend={() => actions.onSendJobDraft(msg.id)}
            />
          ) : null}

          {msg.followUp ? <FollowUpLine note={msg.followUp} /> : null}

          {msg.appActions?.map((action) => (
            <AppActionCard
              key={action.id}
              msg={msg}
              action={action}
              onDecide={(decision) =>
                actions.onDecideAppAction(msg.id, action.id, decision)
              }
            />
          ))}
        </View>
      ) : null}

      {isUser && (msg.savedMemories?.length || savable.length) ? (
        <View style={styles.extrasRow}>
          {msg.savedMemories?.map((memory) => (
            <View
              key={memory.memory_id}
              style={[styles.extraChip, continuous]}
            >
              <HugeiconsIcon
                icon={Brain01Icon}
                size={13}
                color={Colors.secondaryLabel}
                strokeWidth={2}
              />
              <PressableScale
                onPress={() => actions.onOpenMemory(memory.memory_id)}
                accessibilityRole="button"
                accessibilityHint="Opens the memory"
                containerStyle={styles.flexShrink}
              >
                <AppText
                  variant="footnote"
                  color="secondary"
                  numberOfLines={1}
                >
                  {memory.status === "active" ? "Remembered" : "To review"}:{" "}
                  {memory.title}
                </AppText>
              </PressableScale>
              <PressableScale
                onPress={() => actions.onUndoMemory(msg.id, memory)}
                hitSlop={{ top: 8, bottom: 8, left: 6, right: 8 }}
                accessibilityRole="button"
                accessibilityLabel={`Forget ${memory.title}`}
              >
                <AppText variant="footnote" color="tint" weight="600">
                  Undo
                </AppText>
              </PressableScale>
            </View>
          ))}
          {savable.map(({ file, index: fileIndex }) =>
            file.savedToFiles ? (
              <View
                key={`save-${file.name}-${fileIndex}`}
                style={[styles.extraChip, continuous]}
              >
                <HugeiconsIcon
                  icon={Tick02Icon}
                  size={13}
                  color={Colors.systemGreen}
                  strokeWidth={2.2}
                />
                <AppText
                  variant="footnote"
                  color="secondary"
                  numberOfLines={1}
                  style={styles.flexShrink}
                >
                  In My files
                </AppText>
              </View>
            ) : (
              <PressableScale
                key={`save-${file.name}-${fileIndex}`}
                onPress={() =>
                  actions.onSaveToFiles(msg.id, fileIndex)
                }
                accessibilityRole="button"
                containerStyle={styles.extraChipTouch}
                style={[styles.extraChip, continuous]}
              >
                <HugeiconsIcon
                  icon={File01Icon}
                  size={13}
                  color={Colors.tint}
                  strokeWidth={2}
                />
                <AppText
                  variant="footnote"
                  color="tint"
                  weight="600"
                  numberOfLines={1}
                  style={styles.flexShrink}
                >
                  {`Save ${file.name} to My files`}
                </AppText>
              </PressableScale>
            ),
          )}
        </View>
      ) : null}
    </View>
  );
}

export const MessageRow = memo(MessageRowBase);

/** The start of a day in the conversation, with when it began. */
function DayDivider({ label, time }: { label: string; time: string }) {
  const styles = useStyles();
  return (
    <View style={styles.day} accessibilityRole="header">
      <AppText variant="footnote" weight="700">
        {label}
      </AppText>
      <AppText variant="footnote" color="tertiary">
        {time}
      </AppText>
    </View>
  );
}

/** A skill beginning: its tag centred on a rule, a chapter mark in the conversation. */
function Chapter({
  title,
  icon,
  alone,
  accessibilityLabel,
}: {
  title: string;
  icon?: string;
  alone: boolean;
  accessibilityLabel: string;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.chapter, alone && styles.chapterAlone]}>
      <View style={styles.chapterRule} />
      <SkillTag title={title} icon={icon} accessibilityLabel={accessibilityLabel} />
      <View style={styles.chapterRule} />
    </View>
  );
}

/** Whose turn it is: Zoop's face and name, and when it spoke. */
function Author({ time }: { time: string }) {
  const styles = useStyles();
  const { profile, customAvatarUri } = useAgentProfile();
  return (
    <View style={styles.author} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <MascotAvatar size={24} icon={profile.icon} imageUri={customAvatarUri} color={profile.color} />
      <AppText variant="subheadline" weight="600" numberOfLines={1} style={styles.flexShrink}>
        {profile.name}
      </AppText>
      <AppText variant="caption1" color="tertiary">
        {time}
      </AppText>
    </View>
  );
}

// --- Cards under the assistant's messages -----------------------------------------------

type ConnectCta = NonNullable<ChatMessage["connectCta"]>;
type ScheduleProposal = NonNullable<ChatMessage["scheduleProposal"]>;
type JobDraft = NonNullable<ChatMessage["jobApplicationDraft"]>;

function hasMessageCards(msg: ChatMessage) {
  return Boolean(
    msg.offers?.length ||
      msg.connectCta ||
      msg.browserPreview ||
      msg.reminder ||
      msg.brief?.follow_ups.length ||
      msg.scheduleProposal ||
      msg.jobApplicationDraft ||
      msg.followUp ||
      msg.workout ||
      msg.appActions?.length,
  );
}

function ConnectCard({
  cta,
  onConnect,
}: {
  cta: ConnectCta;
  onConnect: (connectUrl: string, toolName: string) => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  return (
    <Card style={[styles.card, styles.connectCard]}>
      <View style={[styles.connectIcon, continuous]}>
        <HugeiconsIcon
          icon={Link02Icon}
          size={20}
          color={Colors.tint}
          strokeWidth={2}
        />
      </View>
      <View style={styles.connectBody}>
        <AppText variant="subheadline" weight="600">
          Connect {cta.tool_name}
        </AppText>
        <AppText variant="footnote" color="secondary">
          Complete authorization, then send done.
        </AppText>
      </View>
      <Button
        title="Connect"
        size="small"
        onPress={() => onConnect(cta.connect_url, cta.tool_name)}
      />
    </Card>
  );
}

function ScheduleProposalCard({
  msg,
  proposal,
  onConfirm,
  onEdit,
  onCancel,
}: {
  msg: ChatMessage;
  proposal: ScheduleProposal;
  onConfirm: () => void;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const styles = useStyles();
  const canAct = canActOnProposal(msg);
  const isConfirming = msg.scheduleAction === "confirming";
  return (
    <Card style={styles.card}>
      <AppText variant="headline">Schedule this task?</AppText>
      <View>
        <DetailRow label="Task" value={proposal.title} first />
        <DetailRow
          label="When"
          value={`${formatScheduleRule(proposal)} (${formatTimezone(
            proposal.timezone,
          )})`}
        />
        <DetailRow label="Does" value={proposal.task} numberOfLines={4} />
        <DetailRow
          label="Delivery"
          value={`${formatDeliveryLabel(proposal.delivery)}${
            proposal.delivery_target ? ` · ${proposal.delivery_target}` : ""
          }`}
        />
      </View>
      <AppText variant="footnote" color="secondary">
        {proposal.summary}
      </AppText>

      {msg.scheduleError ? (
        <AppText variant="footnote" color="destructive">
          {msg.scheduleError}
        </AppText>
      ) : null}

      {proposal.status === "confirmed" ? (
        <StatusLine label="Confirmed" done />
      ) : proposal.status === "dismissed" ? (
        <StatusLine label="Cancelled" />
      ) : (
        <View style={styles.cardActions}>
          <Button
            title={isConfirming ? "Saving..." : "Confirm"}
            size="small"
            loading={isConfirming}
            disabled={!canAct && !isConfirming}
            onPress={onConfirm}
          />
          <Button
            title="Edit"
            variant="tinted"
            size="small"
            disabled={!canAct}
            onPress={onEdit}
          />
          <Button
            title="Cancel"
            variant="tinted"
            size="small"
            disabled={!canAct}
            onPress={onCancel}
          />
        </View>
      )}
    </Card>
  );
}

function JobDraftCard({
  msg,
  draft,
  onSend,
}: {
  msg: ChatMessage;
  draft: JobDraft;
  onSend: () => void;
}) {
  const styles = useStyles();
  const Colors = usePalette();
  const isSending = msg.jobDraftAction === "sending";
  const postUrl = draft.linkedin_post_url?.trim();
  const files = draft.attachments ?? [];
  return (
    <Card style={styles.card}>
      <AppText variant="headline">Job Application Draft</AppText>
      <View>
        <DetailRow
          label="To"
          value={draft.recipient_email}
          numberOfLines={1}
          first
        />
        <DetailRow label="Subject" value={draft.subject} numberOfLines={2} />
        {draft.company ? (
          <DetailRow label="Company" value={draft.company} numberOfLines={1} />
        ) : null}
        {draft.role_title ? (
          <DetailRow label="Role" value={draft.role_title} numberOfLines={1} />
        ) : null}
        {/* The whole email, never cut: this is what will be sent. */}
        <View style={styles.draftBody}>
          <AppText variant="subheadline" selectable>
            {draft.body}
          </AppText>
        </View>
      </View>

      {files.length > 0 ? (
        <View style={styles.draftFiles}>
          {files.map((file, index) => (
            <DraftFileRow key={`${file.document_id}-${index}`} file={file} />
          ))}
        </View>
      ) : null}

      {postUrl ? (
        <View style={styles.postRow}>
          <HugeiconsIcon
            icon={Link02Icon}
            size={14}
            color={Colors.secondaryLabel}
            strokeWidth={2}
          />
          <AppText
            variant="footnote"
            color="secondary"
            numberOfLines={1}
            style={styles.flexShrink}
          >
            From post: {postUrl}
          </AppText>
        </View>
      ) : null}

      {msg.jobDraftError ? (
        <AppText variant="footnote" color="destructive">
          {msg.jobDraftError}
        </AppText>
      ) : null}

      {draft.status === "sent" ? (
        <StatusLine label="Sent" done />
      ) : (
        <View style={styles.cardActions}>
          <Button
            title={
              isSending
                ? "Sending..."
                : draft.status === "failed"
                  ? "Send Again"
                  : "Send"
            }
            size="small"
            loading={isSending}
            disabled={!isSending && !canSendJobDraft(msg)}
            onPress={onSend}
          />
        </View>
      )}
    </Card>
  );
}

/** Under a reply: Zoop is now staying on something, and when it will look. */
function FollowUpLine({ note }: { note: NonNullable<ChatMessage["followUp"]> }) {
  const styles = useStyles();
  const Colors = usePalette();
  const when = new Date(note.check_at).toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  return (
    <View style={styles.statusLine}>
      <HugeiconsIcon
        icon={Tick02Icon}
        size={16}
        color={Colors.systemGreen}
        strokeWidth={2.2}
      />
      <AppText variant="footnote" color="secondary" style={styles.flexShrink}>
        On it. Looking again {when}.
      </AppText>
    </View>
  );
}

/** Longer than this, a value gets the card's width: the label column would squeeze it. */
const INLINE_VALUE_CHARS = 48;

/**
 * A change in one of the user's apps, waiting for the user. Everything on it comes from
 * the action itself, and each value is shown whole: this is what Approve will do, so
 * nothing here may be cut (ADR-054). Only a tap here runs it.
 */
function AppActionCard({
  msg,
  action,
  onDecide,
}: {
  msg: ChatMessage;
  action: AppAction;
  onDecide: (decision: "approve" | "decline") => void;
}) {
  const styles = useStyles();
  const isBusy = msg.appActionBusy === action.id;
  const canAct = canDecideAppAction(msg, action);
  const error =
    action.error_message ??
    (msg.appActionError?.actionId === action.id
      ? msg.appActionError.message
      : null);
  return (
    <Card style={styles.card}>
      <AppText variant="headline">
        {action.app_name}: {action.title}
      </AppText>
      <View>
        {action.fields.map((field, index) =>
          field.value.length > INLINE_VALUE_CHARS ||
          field.value.includes("\n") ? (
            <View key={`${field.label}-${index}`} style={styles.draftBody}>
              <AppText variant="footnote" color="secondary">
                {field.label}
              </AppText>
              <AppText variant="subheadline" selectable>
                {field.value}
              </AppText>
            </View>
          ) : (
            <DetailRow
              key={`${field.label}-${index}`}
              label={field.label}
              value={field.value}
              first={index === 0}
            />
          ),
        )}
      </View>

      {action.attachments.length > 0 ? (
        <View style={styles.draftFiles}>
          {action.attachments.map((file, index) => (
            <DraftFileRow key={`${file.document_id}-${index}`} file={file} />
          ))}
        </View>
      ) : null}

      {error ? (
        <AppText variant="footnote" color="destructive">
          {error}
        </AppText>
      ) : null}

      {action.status === "done" ? (
        <StatusLine label="Done" done />
      ) : action.status === "declined" ? (
        <StatusLine label="Declined" />
      ) : action.status === "expired" ? (
        <StatusLine label="Expired" />
      ) : action.status === "running" ? (
        <StatusLine label="Working on it..." />
      ) : (
        <View style={styles.cardActions}>
          <Button
            title={action.status === "failed" ? "Try Again" : "Approve"}
            size="small"
            loading={isBusy}
            disabled={!canAct && !isBusy}
            accessibilityLabel={`Approve: ${action.app_name}, ${action.title}`}
            onPress={() => onDecide("approve")}
          />
          <Button
            title="Decline"
            variant="tinted"
            size="small"
            disabled={!canAct}
            accessibilityLabel={`Decline: ${action.app_name}, ${action.title}`}
            onPress={() => onDecide("decline")}
          />
        </View>
      )}
    </Card>
  );
}

/** A file the draft sends with the email: its name and size, on a white row. */
function DraftFileRow({ file }: { file: DraftAttachment }) {
  const styles = useStyles();
  const Colors = usePalette();
  const name = file.file_name || file.title;
  const size = file.size_bytes > 0 ? formatFileSize(file.size_bytes) : null;
  return (
    <View
      style={[styles.draftFile, continuous]}
      accessible
      accessibilityLabel={size ? `${name}, ${size}` : name}
    >
      <HugeiconsIcon
        icon={File01Icon}
        size={18}
        color={Colors.tint}
        strokeWidth={2}
      />
      <AppText variant="subheadline" numberOfLines={1} style={styles.flexFill}>
        {name}
      </AppText>
      {size ? (
        <AppText variant="footnote" color="secondary">
          {size}
        </AppText>
      ) : null}
    </View>
  );
}

/** A label and its value on one line of a card, below a hairline unless it is first. */
function DetailRow({
  label,
  value,
  numberOfLines,
  first = false,
}: {
  label: string;
  value: string;
  numberOfLines?: number;
  first?: boolean;
}) {
  const styles = useStyles();
  return (
    <View style={[styles.detailRow, !first && styles.detailRowDivided]}>
      <AppText variant="subheadline" color="secondary" style={styles.detailLabel}>
        {label}
      </AppText>
      <AppText
        variant="subheadline"
        numberOfLines={numberOfLines}
        style={styles.flexFill}
      >
        {value}
      </AppText>
    </View>
  );
}

/** Where a card's request ended up, in place of its buttons. */
function StatusLine({ label, done = false }: { label: string; done?: boolean }) {
  const styles = useStyles();
  const Colors = usePalette();
  return (
    <View style={styles.statusLine}>
      {done ? (
        <HugeiconsIcon
          icon={Tick02Icon}
          size={16}
          color={Colors.systemGreen}
          strokeWidth={2.2}
        />
      ) : null}
      <AppText
        variant="subheadline"
        weight="600"
        color={done ? "success" : "secondary"}
      >
        {label}
      </AppText>
    </View>
  );
}


function formatDeliveryLabel(delivery?: string | null) {
  return (
    (delivery || "chat")
      .split(/[_-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ") || "Chat"
  );
}

/** The schedule card's buttons work only on a stored, pending proposal with no request in flight. */
function canActOnProposal(msg: ChatMessage) {
  return (
    msg.scheduleProposal?.status === "pending" &&
    !msg.scheduleAction &&
    !msg.pending
  );
}

export function canDecideAppAction(msg: ChatMessage, action: AppAction) {
  return (
    (action.status === "pending" || action.status === "failed") &&
    !msg.appActionBusy &&
    !msg.pending
  );
}

export function canSendJobDraft(msg?: ChatMessage) {
  if (!msg?.jobApplicationDraft) return false;
  return (
    (msg.jobApplicationDraft.status === "pending" ||
      msg.jobApplicationDraft.status === "failed") &&
    msg.jobDraftAction !== "sending" &&
    !msg.pending
  );
}


const useStyles = makeStyles((Colors) => StyleSheet.create({
  flexShrink: {
    flexShrink: 1,
  },
  flexFill: {
    flex: 1,
  },
  head: {
    width: "100%",
  },
  day: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "baseline",
    gap: 6,
    marginBottom: 14,
  },
  chapter: {
    alignSelf: "stretch",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginBottom: 10,
  },
  chapterAlone: {
    marginBottom: 0,
  },
  chapterRule: {
    flex: 1,
    height: Hairline,
    backgroundColor: Colors.separator,
  },
  author: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 4,
  },
  message: {
    width: "100%",
  },
  userMessage: {
    alignItems: "flex-end",
  },
  agentMessage: {
    alignItems: "flex-start",
  },
  messageSameSender: {
    marginTop: 4,
  },
  messageNewSender: {
    marginTop: 18,
  },
  messageNewDay: {
    marginTop: 28,
  },
  bubbleTouch: {
    maxWidth: "80%",
  },
  // A reply is open text across the page: long answers, lists, and drafts need the room.
  agentBubbleTouch: {
    width: "100%",
  },
  bubble: {
    ...continuous,
    borderRadius: BUBBLE_RADIUS,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  userBubble: {
    backgroundColor: Colors.bubbleUser,
    borderRadius: 20,
    paddingVertical: 9,
  },
  agentBubble: {
    // Markdown paragraphs bring their own space above and below.
    paddingHorizontal: 0,
    paddingVertical: 0,
  },
  bubbleFiles: {
    marginTop: 6,
    gap: 4,
  },
  bubbleFilesOnly: {
    marginTop: 0,
  },
  bubbleFile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  // What was remembered from a user's message, and saving its PDF, under the bubble.
  extrasRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "flex-end",
    gap: 6,
    marginTop: 6,
    paddingLeft: 48,
  },
  extraChipTouch: {
    maxWidth: "100%",
  },
  extraChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    maxWidth: "100%",
    minHeight: 28,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.pill,
    backgroundColor: Colors.chatCard,
  },

  // --- Cards under the assistant's messages
  cards: {
    width: "100%",
    gap: 8,
  },
  cardsBelowBubble: {
    marginTop: 6,
  },
  card: {
    backgroundColor: Colors.chatCard,
    gap: 10,
  },
  cardActions: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 2,
  },
  detailRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 8,
  },
  detailRowDivided: {
    borderTopWidth: Hairline,
    borderTopColor: Colors.separator,
  },
  detailLabel: {
    width: 68,
  },
  draftBody: {
    paddingTop: 10,
    paddingBottom: 2,
    borderTopWidth: Hairline,
    borderTopColor: Colors.separator,
  },
  draftFiles: {
    gap: 6,
  },
  draftFile: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: Radius.md,
    backgroundColor: Colors.secondaryGroupedBackground,
  },
  postRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  statusLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: 32,
  },
  connectCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    padding: 14,
  },
  connectIcon: {
    width: 36,
    height: 36,
    borderRadius: Radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.tintFill,
  },
  connectBody: {
    flex: 1,
    gap: 2,
  },
}));
