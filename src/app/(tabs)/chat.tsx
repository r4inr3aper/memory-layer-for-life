/**
 * Chat Tab Screen ('/(tabs)/chat')
 *
 * The one conversation with Zoop. Everything sent from anywhere in the app lands here, and
 * everything Zoop posts on its own (briefs, results, follow-ups) is here too; there is no
 * second chat to lose things in. Older side chats are read-only, in Look back.
 * - The conversation, a day at a time, with a welcome and four ways in while it is empty
 * - Assistant replies streamed from the backend API, drawn by `MessageRow`, which is
 *   memoized: this screen re-renders on every keystroke, and its rows must not
 * - Streamed text is applied in small batches, and the list follows the newest message
 *   only while the user is at the end, so reading further up is never interrupted
 * - The latest messages first, with "Load earlier messages" for long threads
 * - Image and PDF attachments, and voice dictation, in the composer
 * - The composer rides on top of the keyboard, frame by frame (`useChatKeyboard`)
 * - `prefill` route param (from Today and Moves): put in the input once, never sent automatically
 * - Skills: `/` or the slash button opens the picker, a chip shows the skill that is on, and
 *   the `skill` route param (from Moves) turns one on. The server keeps a skill for the
 *   thread's follow-ups, and Zoop can open one itself, so the chip follows the thread.
 */

import { AttachmentChips } from "@/components/chat/AttachmentChips";
import { ChatWelcome } from "@/components/chat/ChatWelcome";
import { MessageActionMenu } from "@/components/chat/MessageActionMenu";
import {
    MessageRow,
    canDecideAppAction,
    canSendJobDraft,
    type MessageActions,
} from "@/components/chat/MessageRow";
import { SkillChip } from "@/components/chat/SkillChip";
import { SkillPicker } from "@/components/chat/SkillPicker";
import { SkillRequestSheet } from "@/components/chat/SkillRequestSheet";
import { TypingIndicator } from "@/components/chat/TypingIndicator";
import { WalledLinkHint } from "@/components/chat/WalledLinkHint";
import { AppText, Button, PressableScale } from "@/components/ui";
import { makeStyles, usePalette } from '@/context/ThemeContext';
import type { Palette } from '@/constants/colors';
import {
    Motion,
    ScreenMargin,
    Typography,
    continuous,
} from "@/constants/theme";
import { useAgentProfile } from "@/context/AgentProfileContext";
import {
    useChatSession,
    type ActiveThread,
} from "@/context/ChatSessionContext";
import { showToast } from "@/context/ToastContext";
import { useChatKeyboard } from "@/hooks/useChatKeyboard";
import { useSkills } from "@/hooks/useSkills";
import { useStableActions } from "@/hooks/useStableActions";
import { useVoiceInput } from "@/hooks/useVoiceInput";
import { streamReply } from "@/lib/api/chatStream";
import { ApiError, getErrorMessage, isAbortError } from "@/lib/api/client";
import { lengthBucket, track } from "@/lib/analytics";
import { readChatSnapshot, saveChatSnapshot } from "@/lib/chatSnapshot";
import { markChatSeen } from "@/lib/chatSeen";
import { AttachSheet } from "@/components/chat/AttachSheet";
import { clearChatRequest, openNewChat, useChatRequest } from "@/lib/navigation";
import { refreshAfterReply } from "@/lib/sync";
import { uploadDocument } from "@/lib/api/documents";
import { changeMemoryStatus } from "@/lib/api/memories";
import {
    approveAppAction,
    confirmProposal,
    createSideThread,
    declineAppAction,
    dismissProposal,
    ensureMainThread,
    getThread,
    listMessages,
    sendJobApplicationDraft,
} from "@/lib/api/threads";
import { endThreadSkill } from "@/lib/api/skills";
import type {
    ChatStreamEvent,
    SavedMemory,
    SendMessageBody,
    Skill,
    SkillNote,
} from "@/lib/api/types";
import {
    attachmentFromUri,
    type AttachmentSource,
    pickAttachments,
    type PendingAttachment,
} from "@/lib/attachmentPicker";
import { MAX_ATTACHMENTS } from "@/lib/attachments";
import { pasteText } from "@/lib/clipboard";
import { haptic } from "@/lib/haptics";
import { buildRows } from "@/lib/messageRows";
import { replyPlainText } from "@/lib/replyBlocks";
import {
  matchCommand,
  pickerSkills,
  slashQuery,
  visibleText,
} from "@/lib/skills";
import {
  PASTED_POST_MIN_CHARS,
  findWalledLink,
  textLengthWithoutLinks,
} from "@/lib/walledLinks";
import { ChatMessage, formatMessageTime, toUiMessage } from "@/types";
import {
    Add01Icon,
    ArrowUp02Icon,
    Mic01Icon,
    SlashIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react-native";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import * as WebBrowser from "expo-web-browser";
import {
    startTransition,
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    type ComponentRef,
} from "react";
import {
    ActivityIndicator,
    AppState,
    BackHandler,
    Keyboard,
    NativeScrollEvent,
    NativeSyntheticEvent,
    Platform,
    Pressable,
    StyleSheet,
    TextInput,
    View,
    type AccessibilityState,
} from "react-native";
import Animated, {
    LayoutAnimationConfig,
    useAnimatedStyle,
    useSharedValue,
    withTiming,
    type EntryExitAnimationFunction,
} from "react-native-reanimated";

const MESSAGE_PAGE_LIMIT = 50;
// Past this, a note at the end says what Zoop still reads, and offers a new chat.
const LONG_CHAT_MESSAGES = 60;
// What Zoop reads of a chat (the backend's ASSISTANT_HISTORY_MESSAGES).
const MESSAGES_READ = 40;
// The height of the composer's field and attach button, one line tall.
const COMPOSER_HEIGHT = 40;
const NO_MESSAGES: ChatMessage[] = [];
const NO_REPLY_TEXT = "No reply came back. Try again.";
// How often streamed words reach the screen: fast enough to read as a flow, and far fewer
// renders than one per network chunk.
const STREAM_FLUSH_MS = 48;
// How close to the end the list counts as following the newest message.
const NEAR_END_PX = 80;
// The picker is built once the chat has settled, so opening it never has to wait for it.
const PICKER_PREPARE_MS = 500;
const LOCAL_ID_PREFIX = "local-";
const PDF_TYPE = "application/pdf";
const UNKNOWN_SKILL_CODE = "UNKNOWN_SKILL";

// The send button replacing the microphone (and back): a quick scale-up from 90% with a
// fade, on the strong ease-out. Reduce Motion skips it (withTiming's default).
const COMPOSER_ACTION_TIMING = {
  duration: Motion.duration.small,
  easing: Motion.easeOut,
};
const composerActionEntering: EntryExitAnimationFunction = () => {
  "worklet";
  return {
    initialValues: { opacity: 0, transform: [{ scale: 0.9 }] },
    animations: {
      opacity: withTiming(1, COMPOSER_ACTION_TIMING),
      transform: [{ scale: withTiming(1, COMPOSER_ACTION_TIMING) }],
    },
  };
};

export default function ChatScreen() {
  const styles = useStyles();
  const Colors = usePalette();
  const router = useRouter();
  const { profile } = useAgentProfile();
  const { setActiveThread, reloadSignal } = useChatSession();

  const [thread, setThread] = useState<ActiveThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  // The thread `messages` belong to; until the open thread's messages load, none show.
  const [loadedThreadId, setLoadedThreadId] = useState<string | null>(null);
  const [hasEarlier, setHasEarlier] = useState(false);
  const [isLoadingEarlier, setIsLoadingEarlier] = useState(false);
  const [inputText, setInputText] = useState("");
  const [isAttachOpen, setIsAttachOpen] = useState(false);
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const [isPicking, setIsPicking] = useState(false);
  const [isSending, setIsSending] = useState(false);
  // The message whose Copy / Share menu is open (touch and hold a bubble).
  // Kept after it closes so the preview does not go blank while the menu fades out.
  const [menuMessage, setMenuMessage] = useState<ChatMessage | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  // What Zoop is doing while a tool runs, in plain words; null while it writes or thinks.
  const [activity, setActivity] = useState<string | null>(null);
  const skills = useSkills();
  // The skill shown on the composer: on for the thread, or picked for the next message.
  const [skillSlug, setSkillSlug] = useState<string | null>(null);
  // Picked and not sent yet. The server knows nothing of it, so its state must not win.
  const [isSkillNew, setIsSkillNew] = useState(false);
  const [isPickerOpen, setIsPickerOpen] = useState(false);
  // The text the picker was closed on, so a typed slash does not reopen it at once.
  const [pickerDismissedText, setPickerDismissedText] = useState<string | null>(
    null,
  );
  const [isRequestOpen, setIsRequestOpen] = useState(false);
  const [isPickerPrepared, setIsPickerPrepared] = useState(false);
  const composerHeight = useSharedValue(0);
  const pickerLayerStyle = useAnimatedStyle(() => ({
    bottom: composerHeight.get(),
  }));
  const activeSkill = skills.find((skill) => skill.slug === skillSlug) ?? null;
  // An end-skill request on its way, which the next message must not overtake.
  const skillEndRef = useRef<Promise<unknown> | null>(null);
  const inputRef = useRef<ComponentRef<typeof TextInput>>(null);

  const {
    scrollRef: scrollViewRef,
    areaRef: chatAreaRef,
    onScrollViewLayout,
    trackContentHeight,
    inputStyle: keyboardInputStyle,
    spacerStyle: keyboardSpacerStyle,
  } = useChatKeyboard();
  const streamAbortRef = useRef<AbortController | null>(null);
  const currentThreadIdRef = useRef<string | null>(null);
  // Scroll bookkeeping that keeps the view in place when older messages are added on top.
  const scrollYRef = useRef(0);
  const contentHeightRef = useRef(0);
  // Whether the list follows the newest message, and whether its next move should glide.
  const isNearEndRef = useRef(true);
  const glideNextScrollRef = useRef(false);
  const prependAnchorRef = useRef<{
    contentHeight: number;
    scrollY: number;
  } | null>(null);
  // The input text when dictation started; the transcript is added after it.
  const voiceBaseTextRef = useRef("");

  const chatRequest = useChatRequest();
  const {
    prefill: prefillRoute,
    skill: skillRoute,
    thread: threadRoute,
    new: newRoute,
    shared_file: sharedFile,
    shared_name: sharedName,
    shared_type: sharedType,
  } = useLocalSearchParams<{
    prefill?: string;
    skill?: string;
    /** Open this chat. */
    thread?: string;
    /** Start a new chat; a fresh value each time, so asking twice starts twice. */
    new?: string;
    shared_file?: string;
    shared_name?: string;
    shared_type?: string;
  }>();
  // Asked for from inside the app, or by a link from outside it.
  const prefill = chatRequest?.prefill ?? prefillRoute;
  const skillParam = chatRequest?.skill ?? skillRoute;
  const threadParam = chatRequest?.thread ?? threadRoute;
  const newParam = chatRequest?.new ?? newRoute;
  useEffect(() => {
    if (chatRequest) clearChatRequest(chatRequest.id);
  }, [chatRequest]);

  const routePrefill =
    typeof prefill === "string" && prefill ? prefill : undefined;

  const routeSkill =
    typeof skillParam === "string" && skillParam ? skillParam : undefined;

  const threadId = thread?.id ?? null;
  const visibleMessages = loadedThreadId === threadId ? messages : NO_MESSAGES;

  // Put a prompt from the route (e.g. an idea) in the input once per navigation; the
  // effect below then clears the param so it is not applied again.
  const [appliedPrefill, setAppliedPrefill] = useState<string | undefined>(
    undefined,
  );
  if (routePrefill !== appliedPrefill) {
    setAppliedPrefill(routePrefill);
    if (routePrefill) {
      setInputText(routePrefill);
    }
  }

  useEffect(() => {
    if (routePrefill) {
      router.setParams({ prefill: undefined });
    }
  }, [routePrefill, router]);

  // A screenshot shared from another app arrives attached, waiting for the user's words.
  useEffect(() => {
    if (!sharedFile) return;
    router.setParams({
      shared_file: undefined,
      shared_name: undefined,
      shared_type: undefined,
    });
    attachmentFromUri(sharedFile, sharedName, sharedType)
      .then((attachment) =>
        setAttachments((current) =>
          [...current, attachment].slice(0, MAX_ATTACHMENTS),
        ),
      )
      .catch((error) =>
        showToast(getErrorMessage(error, "Couldn't attach that file")),
      );
  }, [router, sharedFile, sharedName, sharedType]);

  // The same for a skill turned on from another screen.
  const [appliedSkill, setAppliedSkill] = useState<string | undefined>(
    undefined,
  );
  if (routeSkill !== appliedSkill) {
    setAppliedSkill(routeSkill);
    if (routeSkill) {
      setSkillSlug(routeSkill);
      setIsSkillNew(true);
    }
  }

  useEffect(() => {
    if (routeSkill) {
      router.setParams({ skill: undefined });
    }
  }, [routeSkill, router]);


  // A skill removed by a deploy, or a bad link: nothing to show, so nothing stays picked.
  if (skills.length > 0 && skillSlug && !activeSkill) {
    setSkillSlug(null);
    setIsSkillNew(false);
  }

  const voice = useVoiceInput((transcript) => {
    const base = voiceBaseTextRef.current;
    setInputText(base ? `${base} ${transcript}` : transcript);
  });

  // Which chat is on screen (ADR-071). A navigation decides first: a chat from the list or a
  // notification, or a new chat. Otherwise the chat that was open last opens as it last
  // looked, offline too, and the real one replaces it as soon as it loads; with nothing
  // kept, the Zoop chat.
  const realLoadedRef = useRef(false);
  const navigatedRef = useRef(Boolean(threadParam || newParam));
  // A new chat being made on the server; a message sent meanwhile waits for it.
  const pendingThreadRef = useRef<Promise<ActiveThread> | null>(null);
  // A chat just made, known to be empty: loading it would only race a message being sent.
  const freshChatRef = useRef<string | null>(null);
  const [isNewChat, setIsNewChat] = useState(false);
  const [messageTotal, setMessageTotal] = useState(0);

  const showThread = useCallback((next: ActiveThread) => setThread(next), []);

  const openMainThread = useCallback(
    (signal?: AbortSignal) =>
      ensureMainThread(signal)
        .then((resolved) =>
          showThread({ id: resolved.id, kind: resolved.kind, title: resolved.title }),
        )
        .catch((error) => {
          if (isAbortError(error, signal)) return;
          console.error("Failed to open chat:", error);
          showToast(getErrorMessage(error, "Could not open the chat"));
        }),
    [showThread],
  );

  // A navigation that names a chat, or asks for a new one, applied once as it arrives. A
  // skill picked and not sent stays behind with the chat it was picked in; one the same
  // navigation turned on comes along.
  const navKey = threadParam ? `thread:${threadParam}` : newParam ? `new:${newParam}` : null;
  const [appliedNav, setAppliedNav] = useState<string | null>(null);
  const [newChatRequest, setNewChatRequest] = useState<string | null>(null);
  if (navKey && navKey !== appliedNav) {
    setAppliedNav(navKey);
    if (!threadParam || threadParam !== thread?.id) {
      setIsPickerOpen(false);
      setMessages([]);
      setHasEarlier(false);
      setMessageTotal(0);
      setLoadedThreadId(null);
      if (threadParam) {
        setIsSkillNew(false);
        setSkillSlug(null);
        setIsNewChat(false);
        setThread({ id: threadParam, kind: "side", title: null });
      } else {
        if (!skillParam) {
          setIsSkillNew(false);
          setSkillSlug(null);
        }
        setThread(null);
        setIsNewChat(true);
        setNewChatRequest(navKey);
      }
    }
  }

  useEffect(() => {
    if (!navKey) return;
    navigatedRef.current = true;
    // A chat named now wins over a new one still being made.
    if (threadParam) pendingThreadRef.current = null;
    router.setParams({ thread: undefined, new: undefined });
  }, [navKey, threadParam, router]);

  // A new chat is made on the server (an empty one is reused), and shown as loaded at once:
  // there is nothing in it to fetch. A message sent meanwhile waits for it.
  useEffect(() => {
    if (!newChatRequest) return;
    const pending: Promise<ActiveThread> = createSideThread().then((created) => ({
      id: created.id,
      kind: created.kind,
      title: null,
    }));
    pendingThreadRef.current = pending;
    pending
      .then((next) => {
        if (pendingThreadRef.current !== pending) return;
        pendingThreadRef.current = null;
        realLoadedRef.current = true;
        freshChatRef.current = next.id;
        setLoadedThreadId(next.id);
        setIsNewChat(false);
        setThread(next);
      })
      .catch((error) => {
        if (pendingThreadRef.current !== pending) return;
        pendingThreadRef.current = null;
        setIsNewChat(false);
        showToast(getErrorMessage(error, "Could not start a new chat"));
        void openMainThread();
      });
  }, [newChatRequest, openMainThread]);

  // The header and its menu act on the chat on screen.
  useEffect(() => {
    setActiveThread(thread);
  }, [thread, setActiveThread]);

  useEffect(() => {
    const controller = new AbortController();
    void readChatSnapshot().then((snapshot) => {
      if (controller.signal.aborted || navigatedRef.current || realLoadedRef.current) return;
      if (snapshot) {
        setThread((current) => current ?? snapshot.thread);
        setMessages((current) => (current.length ? current : snapshot.messages));
        setLoadedThreadId((current) => current ?? snapshot.thread.id);
        return;
      }
      void openMainThread(controller.signal);
    });
    return () => controller.abort();
  }, [openMainThread]);

  // Kept up to date while nothing is streaming, for the next open.
  useEffect(() => {
    if (!thread || isSending || loadedThreadId !== thread.id || messages.length === 0) return;
    const timer = setTimeout(() => saveChatSnapshot(thread, messages), 800);
    return () => clearTimeout(timer);
  }, [thread, messages, isSending, loadedThreadId]);

  // What is on screen counts as seen, for the dots in the chat list.
  const newestStoredAt = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (isStoredMessage(message) && message.createdAt) return message.createdAt;
    }
    return null;
  }, [messages]);
  useEffect(() => {
    if (threadId && loadedThreadId === threadId && newestStoredAt) {
      markChatSeen(threadId, newestStoredAt);
    }
  }, [threadId, loadedThreadId, newestStoredAt]);

  // The header menu acts on the open thread only while this screen exists.
  useEffect(() => () => setActiveThread(null), [setActiveThread]);

  useEffect(() => {
    currentThreadIdRef.current = threadId;
  }, [threadId]);

  // Messages also arrive while this screen is not looking: a scheduled result, a reminder,
  // the daily brief, or a reply that finished after the connection dropped. Check again
  // whenever the screen comes back into focus (a Feed row, the drawer) or the app returns
  // to the foreground (a notification tap). The first focus is the initial load itself.
  const [refreshCount, setRefreshCount] = useState(0);
  const requestRefresh = useCallback(
    () => setRefreshCount((count) => count + 1),
    [],
  );
  const hasFocusedRef = useRef(false);
  useFocusEffect(
    useCallback(() => {
      if (hasFocusedRef.current) requestRefresh();
      hasFocusedRef.current = true;
    }, [requestRefresh]),
  );
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") requestRefresh();
    });
    return () => subscription.remove();
  }, [requestRefresh]);

  const isSendingRef = useRef(false);
  useEffect(() => {
    isSendingRef.current = isSending;
  }, [isSending]);
  const isSkillNewRef = useRef(false);
  useEffect(() => {
    isSkillNewRef.current = isSkillNew;
  }, [isSkillNew]);

  // The picker is a passing menu: it does not survive leaving the screen.
  useFocusEffect(
    useCallback(
      () => () => {
        setIsPickerOpen(false);
      },
      [],
    ),
  );
  // The thread and clear-count the shown messages were fully loaded for.
  const loadedKeyRef = useRef<string | null>(null);

  // Load the thread's latest messages: in full when the thread opens or the header menu
  // asks (e.g. cleared), and as a check for newer ones on a refresh. A reply streaming in
  // brings its own messages, so a refresh then waits for the next one.
  useEffect(() => {
    if (!threadId) return;
    const key = `${threadId}:${reloadSignal}`;
    if (freshChatRef.current === threadId) {
      freshChatRef.current = null;
      loadedKeyRef.current = key;
      return;
    }
    const isRefresh = loadedKeyRef.current === key;
    if (isRefresh && isSendingRef.current) return;
    // A chat opens at its newest message, with no scroll from the top.
    if (!isRefresh) isNearEndRef.current = true;

    const controller = new AbortController();
    // The chip follows the thread: it opens in a skill, and an idle skill lapses unseen.
    getThread(threadId, controller.signal)
      .then((current) => {
        if (!isSendingRef.current && !isSkillNewRef.current) {
          setSkillSlug(current.active_skill);
        }
        showThread({ id: current.id, kind: current.kind, title: current.title });
      })
      .catch((error) => {
        if (!isAbortError(error, controller.signal)) {
          console.warn("Failed to check the thread's skill:", error);
        }
      });
    listMessages(threadId, { limit: MESSAGE_PAGE_LIMIT }, controller.signal)
      .then((page) => {
        const latest = page.items.map(toUiMessage);
        if (isRefresh) {
          if (!isSendingRef.current) {
            setMessages((prev) => withNewerMessages(prev, latest));
          }
          return;
        }
        prependAnchorRef.current = null;
        realLoadedRef.current = true;
        setMessages(latest);
        setMessageTotal(page.total);
        setHasEarlier(page.total > page.items.length);
        setLoadedThreadId(threadId);
        loadedKeyRef.current = key;
      })
      .catch((error) => {
        if (isAbortError(error, controller.signal)) return;
        if (isRefresh) {
          console.warn("Failed to check for new messages:", error);
          return;
        }
        // The chat kept from last time was deleted elsewhere: the Zoop chat instead.
        if (error instanceof ApiError && error.status === 404) {
          void openMainThread();
          return;
        }
        console.error("Failed to load messages:", error);
        showToast(getErrorMessage(error, "Could not load messages"));
      });

    return () => controller.abort();
  }, [threadId, reloadSignal, refreshCount, showThread, openMainThread]);

  // Stop any reply still streaming into a thread the user left.
  useEffect(() => {
    return () => {
      streamAbortRef.current?.abort();
      streamAbortRef.current = null;
      setIsSending(false);
    };
  }, [threadId]);

  // Build the picker while nothing is happening, so the first tap only has to reveal it.
  const hasSkills = skills.length > 0;
  useEffect(() => {
    if (!hasSkills) return;
    const timer = setTimeout(
      () => startTransition(() => setIsPickerPrepared(true)),
      PICKER_PREPARE_MS,
    );
    return () => clearTimeout(timer);
  }, [hasSkills]);

  const updateMessage = (
    messageId: string,
    update: (msg: ChatMessage) => ChatMessage,
  ) => {
    setMessages((prev) =>
      prev.map((msg) =>
        msg.id === messageId
          ? {
              ...update(msg),
              renderKey: msg.renderKey ?? msg.id,
              isFresh: msg.isFresh,
            }
          : msg,
      ),
    );
  };

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent;
    scrollYRef.current = contentOffset.y;
    isNearEndRef.current =
      contentSize.height - layoutMeasurement.height - contentOffset.y <
      NEAR_END_PX;
  };

  const handleContentSizeChange = (_width: number, height: number) => {
    const anchor = prependAnchorRef.current;
    if (anchor) {
      prependAnchorRef.current = null;
      scrollViewRef.current?.scrollTo({
        y: Math.max(0, anchor.scrollY + height - anchor.contentHeight),
        animated: false,
      });
    } else if (isNearEndRef.current) {
      scrollViewRef.current?.scrollToEnd({
        animated: glideNextScrollRef.current,
      });
      glideNextScrollRef.current = false;
    }
    contentHeightRef.current = height;
    trackContentHeight(height);
  };

  /** Prepends the page of messages before the ones loaded, keeping the scroll position. */
  const handleLoadEarlier = async () => {
    if (!threadId || isLoadingEarlier) return;

    // The server pages back from the newest message; skip every stored one already shown.
    const storedCount = messages.filter(isStoredMessage).length;
    setIsLoadingEarlier(true);
    try {
      const page = await listMessages(threadId, {
        limit: MESSAGE_PAGE_LIMIT,
        offset: storedCount,
      });
      if (currentThreadIdRef.current !== threadId) return;

      const shownIds = new Set(messages.map((msg) => msg.id));
      const older = page.items
        .filter((msg) => !shownIds.has(msg.id))
        .map(toUiMessage);
      if (older.length > 0) {
        prependAnchorRef.current = {
          contentHeight: contentHeightRef.current,
          scrollY: scrollYRef.current,
        };
        setMessages((prev) => {
          const prevIds = new Set(prev.map((msg) => msg.id));
          return [...older.filter((msg) => !prevIds.has(msg.id)), ...prev];
        });
      }
      setHasEarlier(page.total > storedCount + page.items.length);
    } catch (error) {
      console.error("Failed to load earlier messages:", error);
      showToast(getErrorMessage(error, "Could not load earlier messages"));
    } finally {
      setIsLoadingEarlier(false);
    }
  };

  const handleAttachPress = () => {
    if (isPicking || isSending) return;
    if (attachments.length >= MAX_ATTACHMENTS) {
      showToast(`You can attach up to ${MAX_ATTACHMENTS} files.`);
      return;
    }
    Keyboard.dismiss();
    setIsAttachOpen(true);
  };

  const handleAttachChoice = async (source: AttachmentSource) => {
    setIsAttachOpen(false);
    setIsPicking(true);
    try {
      const picked = await pickAttachments(attachments.length, source);
      if (picked.attachments.length > 0) {
        setAttachments((prev) =>
          [...prev, ...picked.attachments].slice(0, MAX_ATTACHMENTS),
        );
      }
      if (picked.errors.length > 0) {
        const more = picked.errors.length - 1;
        showToast(
          more > 0 ? `${picked.errors[0]} (+${more} more)` : picked.errors[0],
          4000,
        );
      }
    } catch (error) {
      console.error("Failed to pick files:", error);
      showToast(getErrorMessage(error, "Could not open the file picker"));
    } finally {
      setIsPicking(false);
    }
  };

  const handleRemoveAttachment = (attachmentId: string) => {
    setAttachments((prev) =>
      prev.filter((attachment) => attachment.id !== attachmentId),
    );
  };

  const handleMicPress = () => {
    if (!voice.isListening) {
      voiceBaseTextRef.current = inputText.trim();
    }
    voice.toggle();
  };

  const closePicker = () => {
    setIsPickerOpen(false);
    setPickerDismissedText(inputText);
  };

  const handleSkillSelect = (skill: Skill) => {
    track('skill_selected', { skill: skill.slug });
    haptic.selection();
    setSkillSlug(skill.slug);
    setIsSkillNew(true);
    setIsPickerOpen(false);
    if (slashQuery(inputText) !== null) {
      setInputText("");
    }
    inputRef.current?.focus();
  };

  const handleSkillRequest = () => {
    closePicker();
    setIsRequestOpen(true);
  };

  const handleInputChange = (text: string) => {
    setPickerDismissedText(null);
    const command = matchCommand(text, skills);
    if (command) {
      handleSkillSelect(command.skill);
      setInputText(command.text);
      return;
    }
    setInputText(text);
  };

  const handleSkillExample = (prompt: string) => {
    setInputText(prompt);
    inputRef.current?.focus();
  };

  const handleSkillRemove = async () => {
    const removed = skillSlug;
    const wasNew = isSkillNew;
    setSkillSlug(null);
    setIsSkillNew(false);
    if (!threadId) return;
    // Also when the skill was only picked: another one may be on underneath it.
    const ending = endThreadSkill(threadId);
    skillEndRef.current = ending.catch(() => undefined);
    try {
      await ending;
    } catch (error) {
      setSkillSlug(removed);
      setIsSkillNew(wasNew);
      showToast(getErrorMessage(error, "Could not turn the skill off"));
    }
  };

  const handleSend = async () => {
    const skill = activeSkill;
    const isSkillOnly =
      !inputText.trim() && attachments.length === 0 && isSkillNew && !!skill;
    // With nothing typed, the skill itself is the message and Zoop opens the conversation.
    const text = isSkillOnly && skill ? `/${skill.slug}` : inputText.trim();
    const files = attachments;
    if ((!text && files.length === 0) || isSending) return;

    // A new chat still being made: the message waits for it.
    let sendThreadId = threadId;
    if (!sendThreadId && pendingThreadRef.current) {
      try {
        sendThreadId = (await pendingThreadRef.current).id;
      } catch {
        return;
      }
    }
    // Until the thread's messages are shown, a sent message would be invisible, or wiped
    // when they arrive; a failed load is retried here.
    if (!sendThreadId || (sendThreadId === threadId && loadedThreadId !== threadId)) {
      showToast("The chat is still loading. Try again in a moment.");
      if (sendThreadId) requestRefresh();
      return;
    }

    if (voice.isListening) {
      voice.toggle();
    }

    const skillNote: SkillNote | undefined = skill
      ? { slug: skill.slug, title: skill.title }
      : undefined;

    const localId = Date.now();
    const userMessageId = `${LOCAL_ID_PREFIX}user-${localId}`;
    const agentMessageId = `${LOCAL_ID_PREFIX}agent-${localId}`;
    const timestamp = formatMessageTime();
    const createdAt = new Date().toISOString();

    haptic.light();
    isNearEndRef.current = true;
    glideNextScrollRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: userMessageId,
        renderKey: userMessageId,
        isFresh: true,
        sender: "user",
        text,
        timestamp,
        createdAt,
        pending: true,
        skill: skillNote,
        attachments: files.length
          ? files.map((file) => ({
              name: file.name,
              mediaType: file.media_type,
              sizeBytes: file.size,
              data: file.media_type === PDF_TYPE ? file.data : undefined,
            }))
          : undefined,
      },
      {
        id: agentMessageId,
        renderKey: agentMessageId,
        isFresh: true,
        sender: "agent",
        // Empty until the reply streams in; the typing indicator stands in for it.
        text: "",
        timestamp,
        createdAt,
        pending: true,
        streaming: true,
        skill: skillNote,
      },
    ]);
    setInputText("");
    setAttachments([]);
    setIsPickerOpen(false);
    setPickerDismissedText(null);
    setActivity(null);
    setIsSending(true);

    const controller = new AbortController();
    streamAbortRef.current = controller;
    let isStored = false;
    let hasReplyText = false;
    let isFinished = false;
    const sentAt = Date.now();
    let firstWordsAt: number | null = null;
    let toolsUsed = 0;
    track('message_sent', {
      skill: skill?.slug ?? null,
      skill_only: isSkillOnly,
      files: files.length,
      length: lengthBucket(text),
    });
    // Streamed words wait here for the next flush.
    let bufferedText = "";
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let hasShownText = false;

    const updateReply = (update: (msg: ChatMessage) => ChatMessage) =>
      updateMessage(agentMessageId, update);

    const stopFlushing = () => {
      if (flushTimer) clearTimeout(flushTimer);
      flushTimer = null;
    };
    const flushText = () => {
      stopFlushing();
      if (!bufferedText) return;
      const chunk = bufferedText;
      const isFirstText = !hasShownText;
      bufferedText = "";
      hasShownText = true;
      updateReply((msg) => ({
        ...msg,
        text: isFirstText ? chunk : msg.text + chunk,
      }));
    };

    const handleEvent = (event: ChatStreamEvent) => {
      switch (event.type) {
        case "turn_started":
          isStored = true;
          setIsSkillNew(false);
          updateMessage(userMessageId, (local) =>
            withLocalFiles(toUiMessage(event.user_message), local),
          );
          break;
        case "text_delta":
          if (firstWordsAt === null) firstWordsAt = Date.now();
          hasReplyText = true;
          setActivity(null);
          bufferedText += event.text;
          // The first words appear at once; the rest arrive in small batches.
          if (!hasShownText) {
            flushText();
          } else if (!flushTimer) {
            flushTimer = setTimeout(flushText, STREAM_FLUSH_MS);
          }
          break;
        case "tool_started":
          toolsUsed += 1;
          flushText();
          setActivity(`${event.label}…`);
          break;
        case "browser":
          updateReply((msg) => ({
            ...msg,
            browserPreview: event.browser_preview,
          }));
          break;
        case "connect_link":
          updateReply((msg) => ({ ...msg, connectCta: event.connect_link }));
          break;
        case "final":
          isFinished = true;
          if (event.message.metadata?.workout) {
            track('gym_saved', {
              exercises: event.message.metadata.workout.exercises.length,
              source: 'chat',
            });
          }
          track('reply_finished', {
            ok: true,
            skill: skill?.slug ?? null,
            first_words_ms: firstWordsAt === null ? null : firstWordsAt - sentAt,
            total_ms: Date.now() - sentAt,
            tools: toolsUsed,
            cards: Boolean(
              event.message.metadata?.app_actions?.length ||
                event.message.metadata?.schedule_proposal ||
                event.message.metadata?.offers?.length
            ),
          });
          stopFlushing();
          bufferedText = "";
          updateReply(() => toUiMessage(event.message));
          // Zoop may have opened a skill itself during the reply.
          if (
            event.message.metadata?.skill &&
            !isSkillNewRef.current &&
            currentThreadIdRef.current === sendThreadId
          ) {
            setSkillSlug(event.message.metadata.skill.slug);
          }
          break;
        case "error":
          isFinished = true;
          track('reply_finished', {
            ok: false,
            skill: skill?.slug ?? null,
            total_ms: Date.now() - sentAt,
            tools: toolsUsed,
            error_code: event.error_code ?? null,
          });
          stopFlushing();
          bufferedText = "";
          updateReply((msg) => ({
            ...msg,
            text: event.message,
            pending: false,
            streaming: false,
          }));
          showToast(event.message);
          break;
      }
    };

    const body: SendMessageBody = {
      content: isSkillOnly ? "" : text,
      timezone: getDeviceTimezone(),
    };
    if (skill) {
      body.skill = skill.slug;
    }
    if (files.length > 0) {
      body.attachments = files.map(({ name, media_type, data }) => ({
        name,
        media_type,
        data,
      }));
    }

    try {
      await skillEndRef.current;
      skillEndRef.current = null;
      await streamReply(sendThreadId, body, handleEvent, controller.signal);

      flushText();
      if (!isFinished) {
        updateReply((msg) => ({
          ...msg,
          text: hasReplyText ? msg.text : NO_REPLY_TEXT,
          streaming: false,
        }));
      }
    } catch (error) {
      stopFlushing();
      if (isAbortError(error, controller.signal)) return;

      flushText();
      console.error("Error sending message:", error);
      // Includes the daily prompt limit: the server's message says what to do.
      const errorMessage = getErrorMessage(error, "Failed to send message");
      if (!isStored) {
        // The server refused the message before storing it: take both bubbles back and
        // return the text and files to the input, so nothing unsaved looks sent.
        setMessages((prev) =>
          prev.filter(
            (msg) => msg.id !== userMessageId && msg.id !== agentMessageId,
          ),
        );
        setInputText((current) => current || (isSkillOnly ? "" : text));
        setAttachments((current) => (current.length > 0 ? current : files));
        // A skill removed by a deploy after this session loaded the list.
        if (error instanceof ApiError && error.code === UNKNOWN_SKILL_CODE) {
          setSkillSlug(null);
          setIsSkillNew(false);
        }
      } else {
        updateReply((msg) => ({
          ...msg,
          text: errorMessage,
          pending: false,
          streaming: false,
        }));
      }
      track('message_failed', {
        stored: isStored,
        status: error instanceof ApiError ? error.status : 0,
        error_code: error instanceof ApiError ? error.code : 'unknown',
      });
      showToast(errorMessage, 3500);
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
        setIsSending(false);
      }
      // The first message names a new chat, and a reply can change anything: a to-do, a
      // routine, a workout.
      refreshAfterReply();
      if (currentThreadIdRef.current === sendThreadId) {
        getThread(sendThreadId)
          .then((current) =>
            showThread({ id: current.id, kind: current.kind, title: current.title }),
          )
          .catch(() => undefined);
      }
    }
  };

  /** Forget a memory saved from a message: it is marked wrong and never used. */
  const handleUndoMemory = async (messageId: string, memory: SavedMemory) => {
    try {
      await changeMemoryStatus(memory.memory_id, "retract");
      updateMessage(messageId, (msg) => ({
        ...msg,
        savedMemories: msg.savedMemories?.filter(
          (item) => item.memory_id !== memory.memory_id,
        ),
      }));
      showToast(`${profile.name} won't use that.`);
    } catch (error) {
      showToast(getErrorMessage(error, "Could not undo"));
    }
  };

  /** Keep a PDF sent in this message in My files, for the assistant to read later. */
  const handleSaveToFiles = async (messageId: string, index: number) => {
    const file = messages.find((msg) => msg.id === messageId)?.attachments?.[index];
    if (!file?.data) return;
    try {
      const document = await uploadDocument({
        name: file.name,
        media_type: PDF_TYPE,
        data: file.data,
      });
      updateMessage(messageId, (msg) => ({
        ...msg,
        attachments: msg.attachments?.map((item, position) =>
          position === index ? { ...item, data: undefined, savedToFiles: true } : item,
        ),
      }));
      showToast(
        document.is_resume ? "Saved to My files as your resume" : "Saved to My files",
      );
    } catch (error) {
      showToast(getErrorMessage(error, "Could not save the file"), 4000);
    }
  };

  const handleOpenConnectLink = async (
    connectUrl: string,
    toolName: string,
  ) => {
    try {
      showToast(`Opening ${toolName} connection...`);
      if (Platform.OS === "web") {
        window.open(connectUrl, "_blank");
      } else {
        await WebBrowser.openAuthSessionAsync(connectUrl);
      }
    } catch (error) {
      showToast(
        getErrorMessage(error, `Could not open ${toolName} connection`),
      );
    }
  };

  const handleConfirmSchedule = async (messageId: string) => {
    const message = messages.find((msg) => msg.id === messageId);
    if (!threadId || message?.scheduleProposal?.status !== "pending") return;

    updateMessage(messageId, (msg) => ({
      ...msg,
      scheduleAction: "confirming",
      scheduleError: undefined,
    }));

    try {
      const result = await confirmProposal(threadId, messageId);
      updateMessage(messageId, () => toUiMessage(result.message));
      haptic.success();
      showToast("Schedule created");
    } catch (error) {
      console.error("Failed to create schedule:", error);
      haptic.error();
      const errorMessage = getErrorMessage(error, "Could not create schedule");
      updateMessage(messageId, (msg) => ({
        ...msg,
        scheduleAction: undefined,
        scheduleError: errorMessage,
      }));
      showToast(errorMessage);
    }
  };

  /** Dismisses a pending proposal. Resolves to whether it worked. */
  const dismissSchedule = async (messageId: string): Promise<boolean> => {
    const message = messages.find((msg) => msg.id === messageId);
    if (!threadId || message?.scheduleProposal?.status !== "pending")
      return false;

    updateMessage(messageId, (msg) => ({
      ...msg,
      scheduleAction: "dismissing",
      scheduleError: undefined,
    }));

    try {
      const updated = await dismissProposal(threadId, messageId);
      updateMessage(messageId, () => toUiMessage(updated));
      return true;
    } catch (error) {
      console.error("Failed to dismiss schedule:", error);
      const errorMessage = getErrorMessage(
        error,
        "Could not cancel the schedule",
      );
      updateMessage(messageId, (msg) => ({
        ...msg,
        scheduleAction: undefined,
        scheduleError: errorMessage,
      }));
      showToast(errorMessage);
      return false;
    }
  };

  const handleCancelSchedule = (messageId: string) => {
    void dismissSchedule(messageId);
  };

  const handleSendJobDraft = async (messageId: string) => {
    const message = messages.find((msg) => msg.id === messageId);
    if (!threadId || !canSendJobDraft(message)) return;

    updateMessage(messageId, (msg) => ({
      ...msg,
      jobDraftAction: "sending",
      jobDraftError: undefined,
    }));

    try {
      const updated = await sendJobApplicationDraft(threadId, messageId);
      const ui = toUiMessage(updated);
      updateMessage(messageId, (msg) => ({
        ...ui,
        jobDraftError:
          ui.jobApplicationDraft?.status === "failed"
            ? (ui.jobApplicationDraft.error_message ?? undefined)
            : undefined,
      }));
      if (ui.jobApplicationDraft?.status === "sent") {
        haptic.success();
        showToast("Email sent");
      } else if (ui.jobApplicationDraft?.status === "failed") {
        haptic.error();
        showToast(
          ui.jobApplicationDraft.error_message || "Could not send the draft",
        );
      }
    } catch (error) {
      console.error("Failed to send job application draft:", error);
      haptic.error();
      const errorMessage = getErrorMessage(error, "Could not send the draft");
      updateMessage(messageId, (msg) => ({
        ...msg,
        jobDraftAction: undefined,
        jobDraftError: errorMessage,
      }));
      showToast(errorMessage);
    }
  };

  /** The one way a change proposed in chat reaches an app: the user's tap on its card. */
  const handleDecideAppAction = async (
    messageId: string,
    actionId: string,
    decision: "approve" | "decline",
  ) => {
    const message = messages.find((msg) => msg.id === messageId);
    const action = message?.appActions?.find((item) => item.id === actionId);
    track('app_action_decided', { decision, app: action?.app ?? null });
    if (!threadId || !message || !action || !canDecideAppAction(message, action)) {
      return;
    }

    if (decision === "decline") haptic.light();
    updateMessage(messageId, (msg) => ({
      ...msg,
      appActionBusy: actionId,
      appActionError: undefined,
    }));

    try {
      const decide =
        decision === "approve" ? approveAppAction : declineAppAction;
      const ui = toUiMessage(await decide(threadId, messageId, actionId));
      updateMessage(messageId, () => ui);
      const decided = ui.appActions?.find((item) => item.id === actionId);
      if (decided?.status === "done") {
        haptic.success();
        showToast("Done");
      } else if (decided?.status === "failed") {
        haptic.error();
        showToast(decided.error_message || "That didn't work");
      }
    } catch (error) {
      console.error("Failed to decide on an app action:", error);
      haptic.error();
      const errorMessage = getErrorMessage(error, "That didn't work");
      updateMessage(messageId, (msg) => ({
        ...msg,
        appActionBusy: undefined,
        appActionError: { actionId, message: errorMessage },
      }));
      showToast(errorMessage);
    }
  };

  const handleEditSchedule = async (messageId: string) => {
    const message = messages.find((msg) => msg.id === messageId);
    if (!message?.scheduleProposal) return;

    setInputText(message.scheduleProposal.original_prompt);
    if (await dismissSchedule(messageId)) {
      showToast("Edit the request, then send it again.");
    }
  };

  // A link to a post that needs a sign-in tells Zoop nothing; until the post itself is
  // pasted or attached, offer both.
  const walledLink = findWalledLink(inputText);
  const showWalledLinkHint =
    walledLink !== null &&
    attachments.length === 0 &&
    textLengthWithoutLinks(inputText) < PASTED_POST_MIN_CHARS;

  const handlePastePostText = async () => {
    const copied = (await pasteText())?.trim();
    if (!copied) {
      haptic.warning();
      showToast("Copy the post's text first, then tap Paste again.", 3500);
      return;
    }
    haptic.light();
    setInputText((current) => `${current.trimEnd()}\n\n${copied}`.trimStart());
  };

  const hasDraft = inputText.trim().length > 0 || attachments.length > 0;
  // A skill just picked can be sent on its own: Zoop asks for what it needs.
  const isSkillDraft = isSkillNew && activeSkill !== null;
  // While dictating, the right button stays the microphone so a tap stops listening.
  const showSendButton = (hasDraft || isSkillDraft) && !voice.isListening;
  const shownSkills = pickerSkills({
    skills,
    text: inputText,
    isOpen: isPickerOpen,
    dismissedText: pickerDismissedText,
  });
  const showPicker = shownSkills.length > 0;
  useEffect(() => {
    if (!showPicker) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        setIsPickerOpen(false);
        setPickerDismissedText(inputText);
        return true;
      },
    );
    return () => subscription.remove();
  }, [showPicker, inputText]);

  const messageActions = useStableActions<MessageActions>({
    onOpenMenu: (msg: ChatMessage) => {
      setMenuMessage(msg);
      setIsMenuOpen(true);
    },
    onConnect: (connectUrl: string, toolName: string) =>
      void handleOpenConnectLink(connectUrl, toolName),
    onConfirmSchedule: (messageId: string) =>
      void handleConfirmSchedule(messageId),
    onEditSchedule: (messageId: string) => void handleEditSchedule(messageId),
    onCancelSchedule: handleCancelSchedule,
    onSendJobDraft: (messageId: string) => void handleSendJobDraft(messageId),
    onDecideAppAction: (
      messageId: string,
      actionId: string,
      decision: "approve" | "decline",
    ) => void handleDecideAppAction(messageId, actionId, decision),
    onOpenMemory: (memoryId: string) =>
      router.push({ pathname: "/memories/[id]", params: { id: memoryId } }),
    onUndoMemory: (messageId: string, memory: SavedMemory) =>
      void handleUndoMemory(messageId, memory),
    onSaveToFiles: (messageId: string, fileIndex: number) =>
      void handleSaveToFiles(messageId, fileIndex),
    onOpenRoutine: (scheduleId: string) =>
      router.push({ pathname: "/schedules/[id]", params: { id: scheduleId } }),
    onOpenLink: (url: string) => {
      WebBrowser.openBrowserAsync(url).catch((error) => {
        showToast(getErrorMessage(error, "Could not open the page"));
      });
    },
  });
  const pickerActions = useStableActions({
    onSelect: handleSkillSelect,
    onRequest: handleSkillRequest,
    onClose: closePicker,
  });

  const welcomeActions = useStableActions({
    onPrefill: (text: string) => {
      setInputText(text);
      inputRef.current?.focus();
    },
    onSkill: (slug: string) => {
      setSkillSlug(slug);
      setIsSkillNew(true);
      inputRef.current?.focus();
    },
  });

  const isLoaded = threadId !== null && loadedThreadId === threadId;
  const rows = useMemo(() => buildRows(visibleMessages), [visibleMessages]);
  const skillIcons = useMemo(
    () =>
      Object.fromEntries(
        skills.map((skill) => [skill.slug, skill.icon]),
      ) as Record<string, string>,
    [skills],
  );
  const lastMessage = visibleMessages[visibleMessages.length - 1];
  // Gone once the reply's words are flowing, back while a tool runs between them.
  const showTyping = isSending && (activity !== null || !lastMessage?.text);

  return (
    <Animated.View ref={chatAreaRef} style={styles.container}>
      <View style={styles.content}>
        {/* Scrollable Messages Thread */}
        <Animated.ScrollView
          ref={scrollViewRef}
          onLayout={onScrollViewLayout}
          style={styles.scrollArea}
          contentContainerStyle={styles.scrollContent}
          keyboardDismissMode={
            Platform.OS === "ios" ? "interactive" : "on-drag"
          }
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={32}
          onContentSizeChange={handleContentSizeChange}
        >
          <Pressable
            onPress={Keyboard.dismiss}
            accessible={false}
            style={styles.scrollInner}
          >
            {/* Older messages, a page at a time */}
            {hasEarlier && visibleMessages.length > 0 ? (
              <Button
                title="Load earlier messages"
                variant="plain"
                size="small"
                loading={isLoadingEarlier}
                onPress={handleLoadEarlier}
                containerStyle={styles.loadEarlier}
              />
            ) : null}

            {(isLoaded || isNewChat) && visibleMessages.length === 0 ? (
              <ChatWelcome
                skills={skills}
                onPrefill={welcomeActions.onPrefill}
                onSkill={welcomeActions.onSkill}
              />
            ) : null}

            {/* Messages */}
            {rows.map((row) => (
              <MessageRow
                key={row.msg.renderKey ?? row.msg.id}
                msg={row.msg}
                gap={row.gap}
                showSkillTag={row.showSkillTag}
                showSkillLabel={row.showSkillLabel}
                skillIcon={row.msg.skill ? skillIcons[row.msg.skill.slug] : undefined}
                day={row.day}
                showAuthor={row.showAuthor}
                actions={messageActions}
              />
            ))}

            {showTyping ? <TypingIndicator activity={activity} /> : null}

            {isLoaded && !isSending && messageTotal >= LONG_CHAT_MESSAGES ? (
              <LongChatNote agentName={profile.name} />
            ) : null}
          </Pressable>
          {/* As tall as the keyboard reaches over the list, so every message can be
                scrolled above the input while the keyboard is open. */}
          <Animated.View style={keyboardSpacerStyle} />
        </Animated.ScrollView>

        <MessageActionMenu
          visible={isMenuOpen}
          text={menuMessage ? replyPlainText(visibleText(menuMessage)) : null}
          isUser={menuMessage?.sender === "user"}
          onClose={() => setIsMenuOpen(false)}
        />

        {/* A tap anywhere outside the picker closes it, and does nothing else. */}
        {showPicker ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closePicker}
            accessible={false}
            importantForAccessibility="no"
            testID="skill-picker-backdrop"
          />
        ) : null}

        {/* Over the thread rather than in the composer's flow, so opening it moves nothing:
            the list keeps its size and only the picker animates. */}
        {isPickerPrepared || showPicker ? (
          // A plain view decides who gets touches, so a closed picker, which stays built,
          // can never catch one meant for the chat, and an open one always can.
          <View
            style={[
              StyleSheet.absoluteFill,
              showPicker ? styles.pickerOpen : styles.pickerClosed,
            ]}
          >
            <Animated.View
              style={[styles.pickerLayer, pickerLayerStyle, keyboardInputStyle]}
            >
              <SkillPicker
                visible={showPicker}
                skills={shownSkills}
                catalog={skills}
                onSelect={pickerActions.onSelect}
                onRequest={pickerActions.onRequest}
                onClose={pickerActions.onClose}
              />
            </Animated.View>
          </View>
        ) : null}

        {/* Composer, carried on top of the keyboard */}
        <Animated.View
          style={[styles.composer, keyboardInputStyle]}
          onLayout={(event) =>
            composerHeight.set(event.nativeEvent.layout.height)
          }
        >
          {activeSkill ? (
            <SkillChip
              skill={activeSkill}
              showExamples={
                isSkillNew &&
                !showPicker &&
                !inputText &&
                attachments.length === 0
              }
              canRemove={!isSending}
              onRemove={() => void handleSkillRemove()}
              onPickExample={handleSkillExample}
            />
          ) : null}

          <AttachmentChips
            attachments={attachments}
            onRemove={handleRemoveAttachment}
          />

          {showWalledLinkHint && walledLink ? (
            <WalledLinkHint
              site={walledLink.site}
              agentName={profile.name}
              onPasteText={() => void handlePastePostText()}
              onAddScreenshot={handleAttachPress}
            />
          ) : null}

          <LayoutAnimationConfig skipEntering>
            <View style={styles.composerRow}>
              {/* Attach images or PDFs */}
              <View style={styles.attachAction}>
                <ComposerButton
                  icon={Add01Icon}
                  tone="fill"
                  size={COMPOSER_HEIGHT - 4}
                  onPress={() => {
                    if (showPicker) closePicker();
                    handleAttachPress();
                  }}
                  loading={isPicking}
                  accessibilityLabel="Add a photo or file"
                />
              </View>

              {/* Skills; typing a slash opens the same list */}
              {skills.length > 0 ? (
                <View style={styles.attachAction}>
                  <ComposerButton
                    icon={SlashIcon}
                    tone={showPicker ? "active" : "fill"}
                    size={COMPOSER_HEIGHT - 4}
                    onPress={() => {
                      if (showPicker) {
                        closePicker();
                      } else {
                        haptic.selection();
                        setPickerDismissedText(null);
                        setIsPickerOpen(true);
                      }
                    }}
                    accessibilityLabel="Skills"
                    accessibilityState={{ expanded: showPicker }}
                  />
                </View>
              ) : null}

              {/* The text field, with the microphone or the send button inside it */}
              <View style={[styles.field, continuous]}>
                <TextInput
                  ref={inputRef}
                  style={styles.textInput}
                  value={inputText}
                  onChangeText={handleInputChange}
                  placeholder={
                    voice.isListening
                      ? "Listening..."
                      : (activeSkill?.placeholder ?? `Message ${profile.name}`)
                  }
                  placeholderTextColor={Colors.placeholder}
                  selectionColor={Colors.tint}
                  // Grows with the text like Messages; Return starts a new line and the
                  // arrow sends.
                  multiline
                  textAlignVertical="center"
                  accessibilityLabel={`Message ${profile.name}`}
                />

                {showSendButton ? (
                  <Animated.View
                    key="send"
                    entering={composerActionEntering}
                    style={styles.fieldAction}
                  >
                    <ComposerButton
                      icon={ArrowUp02Icon}
                      tone="send"
                      size={COMPOSER_HEIGHT - 8}
                      onPress={handleSend}
                      accessibilityLabel="Send message"
                    />
                  </Animated.View>
                ) : (
                  <Animated.View
                    key="mic"
                    entering={composerActionEntering}
                    style={styles.fieldAction}
                  >
                    <ComposerButton
                      icon={Mic01Icon}
                      tone={voice.isListening ? "active" : "plain"}
                      size={COMPOSER_HEIGHT - 8}
                      onPress={handleMicPress}
                      accessibilityLabel={
                        voice.isListening ? "Stop voice input" : "Voice input"
                      }
                      accessibilityState={{ selected: voice.isListening }}
                    />
                  </Animated.View>
                )}
              </View>
            </View>
          </LayoutAnimationConfig>
        </Animated.View>
        <SkillRequestSheet
          visible={isRequestOpen}
          onClose={() => setIsRequestOpen(false)}
        />
        <AttachSheet
          visible={isAttachOpen}
          onClose={() => setIsAttachOpen(false)}
          onChoose={(source) => void handleAttachChoice(source)}
        />
      </View>
    </Animated.View>
  );
}

// --- Composer ---------------------------------------------------------------------------

type ComposerTone = "fill" | "plain" | "send" | "active";

const composerTones = (Colors: Palette): Record<
  ComposerTone,
  { background: string; glyph: string; strokeWidth: number }
> => ({
  // The attach button: a glyph on a light fill beside the field.
  fill: {
    background: Colors.tertiaryFill,
    glyph: Colors.secondaryLabel,
    strokeWidth: 2.2,
  },
  // The microphone inside the field.
  plain: {
    background: "transparent",
    glyph: Colors.secondaryLabel,
    strokeWidth: 2,
  },
  // The send button: in ink, like the user's bubbles.
  send: { background: Colors.sendButton, glyph: Colors.sendGlyph, strokeWidth: 2.5 },
  // The microphone while listening.
  active: { background: Colors.tint, glyph: Colors.white, strokeWidth: 2 },
});

/**
 * A round glyph button in the composer. `IconButton` has neither a loading state nor
 * `accessibilityState`, which the attach and microphone buttons need, so this one is
 * built on `PressableScale` the same way (44 pt touch target whatever its size).
 */
/**
 * At the end of a long chat: the model reads only the newest messages of a chat, plus what
 * it remembers, so a new subject is better off in a new chat. Said once, with the way out.
 */
function LongChatNote({ agentName }: { agentName: string }) {
  const styles = useStyles();
  return (
    <View style={styles.longNote}>
      <AppText variant="footnote" color="secondary" style={styles.longNoteText}>
        A long chat. {agentName} reads its last {MESSAGES_READ} messages and what it remembers
        about you. A new subject goes better in a new chat.
      </AppText>
      <Button
        title="New chat"
        variant="tinted"
        size="small"
        analyticsId="long_chat_new"
        onPress={openNewChat}
      />
    </View>
  );
}

function ComposerButton({
  icon,
  tone,
  size,
  onPress,
  loading = false,
  accessibilityLabel,
  accessibilityState,
}: {
  icon: IconSvgElement;
  tone: ComposerTone;
  size: number;
  onPress: () => void;
  loading?: boolean;
  accessibilityLabel: string;
  accessibilityState?: AccessibilityState;
}) {
  const styles = useStyles();
  const palette = composerTones(usePalette())[tone];
  const slop = Math.max(0, (44 - size) / 2);
  return (
    <PressableScale
      onPress={loading ? undefined : onPress}
      hitSlop={{ top: slop, bottom: slop, left: slop, right: slop }}
      pressedScale={0.92}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ ...accessibilityState, busy: loading }}
      style={[
        styles.composerButton,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          backgroundColor: palette.background,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.glyph} />
      ) : (
        <HugeiconsIcon
          icon={icon}
          size={Math.round(size * 0.6)}
          color={palette.glyph}
          strokeWidth={palette.strokeWidth}
        />
      )}
    </PressableScale>
  );
}

/** Stored on the server, as opposed to an optimistic bubble or a local error reply. */
function isStoredMessage(msg: ChatMessage) {
  return !msg.id.startsWith(LOCAL_ID_PREFIX);
}

/**
 * The shown messages with any stored ones that arrived since added at the end. When
 * something new arrived, unsaved placeholders go (e.g. a bubble saying the connection
 * dropped, now that the stored reply is here). Nothing new: the same array, so the list
 * does not re-render or scroll.
 */
function withNewerMessages(
  shown: ChatMessage[],
  latest: ChatMessage[],
): ChatMessage[] {
  const shownIds = new Set(shown.map((msg) => msg.id));
  const added = latest.filter((msg) => !shownIds.has(msg.id));
  // What was remembered from a message arrives once the chat has been quiet for a few
  // minutes, so a refresh brings it to messages already shown as well.
  const fresh = new Map(latest.map((msg) => [msg.id, msg]));
  let remembered = false;
  const refreshed = shown.map((msg) => {
    const update = fresh.get(msg.id);
    if (!update || savedKey(update) === savedKey(msg)) return msg;
    remembered = true;
    return { ...msg, savedMemories: update.savedMemories };
  });
  if (added.length === 0) return remembered ? refreshed : shown;
  return [...refreshed.filter(isStoredMessage), ...added];
}

function savedKey(msg: ChatMessage): string {
  return (msg.savedMemories ?? [])
    .map((memory) => `${memory.memory_id}:${memory.status}`)
    .join(",");
}

/**
 * The stored version of a message just sent, keeping the bytes of the PDFs it carried:
 * the server keeps only their names, and they can still be saved to My files.
 */
function withLocalFiles(stored: ChatMessage, local: ChatMessage): ChatMessage {
  if (!stored.attachments || !local.attachments) return stored;
  return {
    ...stored,
    attachments: stored.attachments.map((file, index) => {
      const sent = local.attachments?.[index];
      return sent?.data && sent.name === file.name ? { ...file, data: sent.data } : file;
    }),
  };
}

/** IANA timezone of the device, sent with each message for times and schedules. */
function getDeviceTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

const useStyles = makeStyles((Colors) => StyleSheet.create({
  longNote: {
    marginTop: 18,
    marginHorizontal: 8,
    alignItems: "center",
    gap: 8,
  },
  longNoteText: {
    textAlign: "center",
    maxWidth: 320,
  },
  container: {
    flex: 1,
    backgroundColor: Colors.systemBackground,
  },
  content: {
    flex: 1,
    justifyContent: "space-between",
  },
  scrollArea: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: ScreenMargin,
    paddingTop: 8,
    paddingBottom: 12,
    flexGrow: 1,
  },
  scrollInner: {
    flexGrow: 1,
  },
  loadEarlier: {
    alignSelf: "center",
    marginTop: 2,
  },
  flexShrink: {
    flexShrink: 1,
  },
  flexFill: {
    flex: 1,
  },

  // --- Composer
  composer: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: Platform.OS === "ios" ? 10 : 8,
    backgroundColor: Colors.systemBackground,
  },
  pickerLayer: {
    position: "absolute",
    left: 12,
    right: 12,
  },
  pickerOpen: {
    pointerEvents: "box-none",
  },
  pickerClosed: {
    pointerEvents: "none",
  },
  composerRow: {
    flexDirection: "row",
    // Buttons stay on the bottom line while the field grows upward.
    alignItems: "flex-end",
    gap: 8,
  },
  fieldAction: {
    marginBottom: 4,
  },
  attachAction: {
    marginBottom: 2,
  },
  composerButton: {
    alignItems: "center",
    justifyContent: "center",
  },
  field: {
    flex: 1,
    flexDirection: "row",
    alignItems: "flex-end",
    minHeight: COMPOSER_HEIGHT,
    paddingLeft: 16,
    paddingRight: 4,
    borderRadius: COMPOSER_HEIGHT / 2,
    backgroundColor: Colors.chatCard,
  },
  textInput: {
    flex: 1,
    marginRight: 6,
    paddingHorizontal: 0,
    // About five lines, then it scrolls inside the field.
    maxHeight: 120,
    paddingTop: Platform.OS === "ios" ? 10 : 8,
    paddingBottom: Platform.OS === "ios" ? 10 : 8,
    fontSize: Typography.body.fontSize,
    letterSpacing: Typography.body.letterSpacing,
    color: Colors.label,
  },
}));
