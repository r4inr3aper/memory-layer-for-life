/**
 * Backend API Wire Types
 *
 * Request and response shapes of the backend API (`/api/v1`), exactly as they travel:
 * snake_case keys and ISO 8601 datetime strings.
 */

// --- Shared ----------------------------------------------------------------------------

/** One page of a collection. */
export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

/** Offset pagination accepted by collection endpoints (`limit` is 1..200, default 50). */
export interface PageParams {
  limit?: number;
  offset?: number;
}

/** Body of every non-2xx JSON response. */
export interface ApiErrorBody {
  error_code: string;
  message: string;
  detail: string | null;
}

// --- User ------------------------------------------------------------------------------

export type PersonaVibe = 'balanced' | 'dry' | 'warm' | 'coach' | 'calm' | 'hype' | 'curious';
export type PersonaLength = 'short' | 'balanced' | 'full';
export type PersonaHumour = 'none' | 'light' | 'plenty';

/** How the assistant sounds (ADR-081). Tone only; the server checks the note. */
export interface Persona {
  vibe: PersonaVibe;
  length: PersonaLength;
  humour: PersonaHumour;
  note: string;
}

export interface Me {
  id: string;
  email: string | null;
  display_name: string | null;
  /** Shows the owner console. The server still checks every call. */
  is_owner?: boolean;
  /** `null` means the default name, Zoop. */
  assistant_name: string | null;
  assistant_subtitle: string | null;
  /** An icon key chosen in the agent editor. */
  assistant_icon: string | null;
  /** `#RRGGBB`. */
  assistant_color: string | null;
  /** How it sounds. Missing from a server older than ADR-081. */
  persona?: Persona;
  notifications_enabled: boolean;
  /** Whether the user's chat messages become memories. */
  memory_capture_enabled: boolean;
  /** IANA timezone the app last reported; briefs and due dates use it. */
  timezone: string | null;
  /** A daily brief in chat at `brief_time` (HH:MM, local). */
  brief_enabled: boolean;
  brief_time: string;
  /** Push for reminders the user set. */
  reminders_enabled: boolean;
  /** HH:MM; no brief push between them. The end may be earlier than the start. */
  quiet_hours_start: string | null;
  quiet_hours_end: string | null;
  created_at: string;
}

/** Only the fields sent change. A text field sent as `null` or `""` returns to the default. */
export interface UpdateMeBody {
  assistant_name?: string | null;
  assistant_subtitle?: string | null;
  assistant_icon?: string | null;
  assistant_color?: string | null;
  notifications_enabled?: boolean;
  memory_capture_enabled?: boolean;
  timezone?: string;
  brief_enabled?: boolean;
  brief_time?: string;
  reminders_enabled?: boolean;
  /** Send both, or both as `null`. */
  quiet_hours_start?: string | null;
  quiet_hours_end?: string | null;
}

/**
 * Today's prompts. A prompt is a chat message sent or a scheduled run; the day is the UTC
 * calendar day, so it resets at `resets_at` (UTC midnight). Tokens and cost are today's.
 */
export interface Usage {
  /** The UTC day counted, YYYY-MM-DD. */
  day: string;
  resets_at: string;
  prompts_used: number;
  /** `null` when there is no limit. */
  prompt_limit: number | null;
  prompts_remaining: number | null;
  chat_messages: number;
  scheduled_runs: number;
  input_tokens: number;
  output_tokens: number;
  /** Decimal as a string, e.g. "0.012345"; `null` when the price is unknown. */
  estimated_cost_usd: string | null;
  /** ISO 4217 code of `estimated_cost`, e.g. "INR". */
  currency: string;
  /** `estimated_cost_usd` in `currency`, at the backend's fixed rate. */
  estimated_cost: string | null;
}

/**
 * `proposed`: saved from chat, not yet reviewed. `active`: accepted or written by the user.
 * `superseded`: replaced by a newer version or merged into another memory. `retracted`:
 * marked as wrong (kept as history, never used).
 */
export type MemoryStatus = "proposed" | "active" | "superseded" | "retracted";

/**
 * A memory from the user's chats or written by them. `memory_type` is e.g. "semantic_fact"
 * or "preference".
 */
export interface MemoryItem {
  id: string;
  memory_type: string;
  content: string;
  /** The whole text as a person reads it, with no label such as "Joke:" in front. */
  display_text?: string;
  normalized_content: string | null;
  status: MemoryStatus;
  confidence: number | null;
  valid_from: string | null;
  valid_until: string | null;
  observed_at: string | null;
  supersedes_memory_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  /**
   * Who wrote the text: the memory pipeline, the user (by hand or by correcting), Zoop
   * (a reminder), or a connected app (a calendar event).
   */
  created_by: "pipeline" | "user" | "assistant" | "app";
  /** Health, feelings, or other private matters: shown here, never given to Zoop. */
  sensitive: boolean;
  /** Whether what it describes is open, planned, or done. */
  state: "not_applicable" | "open" | "planned" | "done" | null;
  /** YYYY-MM-DD: when a to-do is due. */
  due_on: string | null;
  /** When the user is reminded; cleared once sent. */
  remind_at: string | null;
  closed_at: string | null;
  close_reason: "done" | "dropped" | null;
  /** A short label for lists: the extractor's title, or the content trimmed for a list. */
  title: string;
}

/** What is open in the user's life now; each list soonest due first. */
export interface LifeOverview {
  /** The user's local date, YYYY-MM-DD. */
  today: string;
  timezone: string;
  overdue: MemoryItem[];
  due_today: MemoryItem[];
  /** Due in the next seven days. */
  upcoming: MemoryItem[];
  later: MemoryItem[];
  /** No due date. */
  someday: MemoryItem[];
  /** Goals and projects. */
  goals: MemoryItem[];
  /** Open items untouched for two weeks. */
  stale_ids: string[];
  reminders: MemoryItem[];
  recently_done: MemoryItem[];
  /** Open questions and unresolved problems: open, but nothing to tick off. */
  questions: MemoryItem[];
  /**
   * Open items from an imported chat nobody has looked at: keep (accept), done, or drop.
   * They are in none of the lists above until kept.
   */
  triage: MemoryItem[];
}

/** An open item that involves people. */
export interface TodayPromise {
  memory: MemoryItem;
  people: string[];
}

/** A calendar event of today or tomorrow, with what the user's memories say about its people. */
export interface TodayMeeting {
  event: MemoryItem;
  people: string[];
  related: MemoryItem[];
}

/** The Feed's cards, each something to act on; computed without a model. */
export interface TodayCards {
  /** The user's local date, YYYY-MM-DD. */
  today: string;
  timezone: string;
  /** Overdue, due or reminded today, promises to people, then due this week; at most 5. */
  next_actions: MemoryItem[];
  promises: TodayPromise[];
  meetings: TodayMeeting[];
  /** An idea, intention, or goal noted weeks ago and untouched since: still on? */
  resurface: MemoryItem | null;
  /** The newest memories the pipeline was unsure of; at most 3. */
  to_confirm: MemoryItem[];
  /** Memories made in the last week that wait for review. */
  review_count: number;
  /** Something the user lived through a while back, for the evening. */
  past_you?: MemoryItem | null;
  /** A decision old enough to know how it turned out. */
  decision_check?: MemoryItem | null;
  /** What the user has been thinking about lately, newest first. */
  on_your_mind?: MemoryItem[];
}

export type MoveKind =
  | "spark"
  | "wander"
  | "taste"
  | "pause"
  | "person"
  | "idea"
  | "useful";

export type MoveMood = "bored" | "five_minutes" | "unwind" | "curious";

export type MoveDecision = "played" | "skipped";

/** One card. Play opens a chat (`skill`, `prompt`), or the quiet screen (`seconds`). */
export interface Move {
  id: string;
  kind: MoveKind;
  title: string;
  detail: string;
  /** Why today, on a card from the user's own life. */
  why: string | null;
  play_label: string;
  skill: string | null;
  prompt: string | null;
  seconds: number | null;
}

export interface MoodPicks {
  mood: MoveMood;
  label: string;
  moves: Move[];
}

/** Five cards a day. An empty `cards` means today's hand is finished. */
export interface Hand {
  day: string;
  cards: Move[];
  dealt: number;
  played: number;
  /** Today's fact, whatever happened to the hand. */
  spark: Move;
  more_sparks: Move[];
  /** All of today's cards, in order. None ever leave. */
  deck?: Move[];
  /** Cards started today. */
  started?: Move[];
  moods: MoodPicks[];
  has_played_before: boolean;
}

/** A card of a channel's day, linked to the page it rests on (ADR-070). */
export interface ChannelCard {
  id: string;
  title: string;
  body: string;
  url: string;
  source_title: string | null;
  site: string;
}

/** A feed the user described, filled from the web once a day. */
export interface Channel {
  id: string;
  title: string;
  prompt: string;
  /** The day the cards were made for, YYYY-MM-DD. */
  day: string | null;
  /** Today's cards are not made yet. */
  stale: boolean;
  cards: ChannelCard[];
}

/** One of the user's thoughts in "Your mind": a memory, by id (ADR-063). */
export interface MindThoughts {
  thoughts: MindThought[];
  revisit: MindThought[];
  feelings: MindThought[];
  /** Marked sensitive: counted, never listed. */
  private_feelings: number;
}

/** One thought, with what is already known about it. */
export interface MindThoughtDetail {
  thought: MindThought;
  text: string;
  themes: { name: string; line: string }[];
  links: { thought: MindThought; why: string }[];
  shifts: { thought: MindThought; line: string; moved_from: boolean }[];
  related: MindThought[];
}

export interface MindThought {
  id: string;
  /** Its memory type: idea, reflection, decision, goal, plan, open_loop, ... */
  kind: string;
  title: string;
  created_at: string;
  done: boolean;
}

export interface MindTheme {
  name: string;
  /** What connects the thoughts, in one line. */
  line: string;
  thoughts: MindThought[];
}

export interface MindLink {
  first: MindThought;
  second: MindThought;
  why: string;
}

export interface MindShift {
  before: MindThought;
  after: MindThought;
  /** How the view moved. */
  line: string;
}

export interface MindPointer {
  thought: MindThought;
  text: string;
}

/**
 * The user's thoughts read together. Every item was checked in code against the thoughts it
 * cites; the counts are the data's own. `stale`: the thoughts changed since it was drawn.
 */
export interface MindMap {
  thought_count: number;
  kinds: { kind: string; count: number }[];
  enough: boolean;
  stale: boolean;
  updated_at: string | null;
  portrait: string | null;
  themes: MindTheme[];
  links: MindLink[];
  shifts: MindShift[];
  /** The user's own words, exactly. */
  quote: MindPointer | null;
  next_step: MindPointer | null;
  questions: MindPointer[];
}

/** The Sunday poster: the last seven days, in a few true numbers. */
export interface WeekPoster {
  start: string;
  end: string;
  title: string;
  done: number;
  moves_played: number;
  person: string | null;
  theme: string | null;
}

/** Something Zoop is staying on until it is finished. */
export interface FollowUp {
  id: string;
  thread_id: string | null;
  title: string;
  waiting_for: string;
  next_step: string;
  latest: string | null;
  status: "open" | "done" | "dropped";
  /** When Zoop next looks; `null` once closed. */
  check_at: string | null;
  closed_at: string | null;
  created_at: string;
}

/** Under a reply: Zoop is now staying on this. */
export interface FollowUpNote {
  follow_up_id: string;
  title: string;
  check_at: string;
}

export interface BriefPreview {
  /** Markdown, as posted to chat. */
  text: string;
  summary: string;
  follow_ups: { memory_id: string; content: string; due_on: string | null }[];
  nothing_to_say: boolean;
}

export type InsightKind =
  | "money"
  | "people.top"
  | "people.quiet"
  | "follow_through"
  | "goal.quiet"
  | "theme";

/** Something the user's memories show over time, with the memories it rests on. */
export interface Insight {
  /** Names the insight and its period; sent back with feedback. */
  key: string;
  kind: InsightKind;
  title: string;
  body: string;
  memory_ids: string[];
  /** What opening it shows: a person, a memory, the to-do list, or the memories. */
  target: "person" | "memory" | "todo" | "memories";
  target_id: string | null;
  /** Who or what it is about, when that is one name. */
  person_name?: string | null;
}

export interface ImportParticipant {
  name: string;
  messages: number;
  /** Conversations this person took part in. */
  conversations: number;
}

/** A chat export: `previewed` until started, then `queued` while the pipeline works. */
export interface ChatImport {
  id: string;
  file_name: string;
  status: "previewed" | "queued";
  /** Most messages first. */
  participants: ImportParticipant[];
  message_count: number;
  all_conversations: number;
  first_message_at: string | null;
  last_message_at: string | null;
  owner_name: string | null;
  since: string | null;
  /** Conversations queued, once started. */
  unit_count: number | null;
  /** Estimated cost of one extraction in `currency` (a decimal string), or null. */
  cost_per_conversation: string | null;
  currency: string;
  progress: {
    done: number;
    failed: number;
    waiting: number;
    memories: number;
  } | null;
  created_at: string;
}

export interface StartImportBody {
  me: string;
  since?: string | null;
  only_my_conversations?: boolean;
  max_conversations?: number;
}

export interface FileMemoryResult {
  raw_message_id: string;
  processing_run_id: string;
  /** What was read from the file. */
  text: string;
  /** False when the same file was given before. */
  created: boolean;
}

/** An app that can be a memory source (Google Calendar for now). */
export interface SourceApp {
  app: string;
  connected: boolean;
  enabled: boolean;
  last_synced_at: string | null;
  /** Why the last sync failed, written for people. */
  error: string | null;
}

/** A chat message matching a search. Matches in `snippet` are wrapped in << and >>. */
export interface MessageHit {
  message_id: string;
  thread_id: string;
  thread_title: string;
  thread_kind: "main" | "side";
  role: "user" | "assistant";
  snippet: string;
  created_at: string;
}

export interface MemoryListParams extends PageParams {
  /** Default: `proposed` and `active`. */
  status?: MemoryStatus[];
  memory_type?: string;
  order?: "newest" | "oldest";
}

/** A memory the user writes, or saves from a held-back message. Saved as `active`. */
export interface CreateMemoryBody {
  memory_type?: string;
  content: string;
  sensitive?: boolean;
  /** For a to-do: YYYY-MM-DD. */
  due_on?: string | null;
  /** For a to-do: ISO time with an offset, in the future. */
  remind_at?: string | null;
}

/**
 * Only sent fields change. New `content` makes a new version with its own id. `due_on` and
 * `remind_at` sent as `null` clear them.
 */
export interface UpdateMemoryBody {
  content?: string;
  memory_type?: string;
  sensitive?: boolean;
  due_on?: string | null;
  remind_at?: string | null;
}

/** A message a memory rests on. */
export interface MemorySource {
  raw_message_id: string;
  source_role: "supporting" | "contradicting" | "contextual";
  /** The words of the message the memory rests on. */
  evidence_text: string | null;
  source: string;
  sent_at: string | null;
  content: string;
  /** The chat it was said in, while that chat exists. */
  thread_id: string | null;
}

export interface MemoryEntity {
  entity_id: string;
  entity_type: string;
  canonical_name: string;
  relationship_type: string;
}

export type MemoryEventAction =
  | "created"
  | "accepted"
  | "retracted"
  | "restored"
  | "edited"
  | "corrected"
  | "superseded"
  | "merged"
  | "replaced"
  | "suggestion_dismissed"
  | "completed"
  | "dropped"
  | "reopened"
  | "scheduled"
  | "reminded"
  /** Said again later: the new evidence was added to this memory instead of a duplicate. */
  | "mentioned_again";

export interface MemoryEvent {
  id: string;
  action: MemoryEventAction;
  details: Record<string, unknown>;
  created_at: string;
}

export interface MemoryVersion {
  id: string;
  content: string;
  created_at: string;
}

export interface MemoryDetail extends MemoryItem {
  sources: MemorySource[];
  entities: MemoryEntity[];
  /** Oldest first. */
  history: MemoryEvent[];
  /** Older versions and memories merged into or replaced by this one, newest first. */
  replaced: MemoryVersion[];
  /** When superseded: the memory that replaced this one. */
  replaced_by_id: string | null;
}

export type SuggestionKind = "duplicate" | "conflict";

/** Two memories that look like duplicates or like they conflict. `first` is the older. */
export interface MemorySuggestion {
  kind: SuggestionKind;
  first: MemoryItem;
  second: MemoryItem;
  /** 0 to 1. */
  similarity: number;
  shared_entities: number;
}

export interface HeldBackMessage {
  raw_message_id: string;
  content: string;
  sent_at: string | null;
  thread_id: string | null;
}

/** A message the pipeline would not turn into memories on its own. */
export interface HeldBack {
  run_id: string;
  held_at: string | null;
  /** `unclear`: nothing reliable was found. `unreadable`: the extraction was unusable. */
  reason: "unclear" | "unreadable";
  messages: HeldBackMessage[];
}

/** A conversation that could not be saved as memories, ready to try again. */
export interface FailedMemorySave {
  run_id: string;
  error_code: string | null;
  failed_at: string | null;
  messages: { content: string }[];
}

export interface ReviewInbox {
  proposed_count: number;
  suggestions: MemorySuggestion[];
  held_back: HeldBack[];
  held_back_count: number;
  /** Older servers leave these out. */
  failed?: FailedMemorySave[];
  failed_count?: number;
}

export interface MemorySearchHit {
  memory: MemoryItem;
  rank: number;
}

export interface MemorySearchResult {
  query: string;
  items: MemorySearchHit[];
  degraded: boolean;
}

/** A person, place, or thing the user's memories mention. */
export interface Person {
  id: string;
  entity_type: string;
  name: string;
  memory_count: number;
  last_seen_at: string | null;
}

export interface PersonDetail extends Person {
  aliases: string[];
  /** Newest first. */
  memories: MemoryItem[];
}

export type UsageGranularity = "day" | "week" | "month";

/** One day, week, or month of usage. Periods are UTC; weeks start on Monday. */
export interface UsagePeriod {
  /** The period's first day, YYYY-MM-DD. */
  start: string;
  prompts: number;
  /** Decimal as a string, e.g. "0.0312". */
  cost_usd: string;
  /** `cost_usd` in the history's `currency`. */
  cost: string;
  input_tokens: number;
  output_tokens: number;
}

/** The last 14 days, 12 weeks, or 12 months, oldest first; the last is the current one. */
export interface UsageHistory {
  granularity: UsageGranularity;
  /** ISO 4217 code of every `cost`, e.g. "INR". */
  currency: string;
  periods: UsagePeriod[];
  total_cost_usd: string;
  total_cost: string;
  total_prompts: number;
}

export interface AccountDeletion {
  apps_disconnected: number;
  /** Apps Composio could not revoke; the user should revoke them in each app. */
  apps_not_disconnected: number;
  /** Whether the Supabase sign-in was deleted too. */
  identity_deleted: boolean;
}

export type DevicePlatform = "ios" | "android" | "web";

export interface RegisterPushTokenBody {
  /** An Expo push token, e.g. `ExponentPushToken[...]`. */
  token: string;
  platform: DevicePlatform;
  local_reminders?: boolean;
}

export interface FeedbackBody {
  /** 1 to 4000 characters. */
  message: string;
  platform?: DevicePlatform;
  app_version?: string;
}

export interface FeedbackResult {
  id: string;
  created_at: string;
}

// --- Threads and messages --------------------------------------------------------------

/**
 * `main`: the Zoop chat, where Zoop's own messages arrive (the brief, reminders). `side`: a
 * chat the user started. `routine`: one routine's results (ADR-071).
 */
export type ThreadKind = "main" | "side" | "routine";

/** A chat's newest message, cut short, in the chat list. */
export interface ThreadPreview {
  role: ChatRole;
  text: string;
  created_at: string;
}

export interface Thread {
  id: string;
  kind: ThreadKind;
  title: string;
  created_at: string;
  /** Moves forward with every new message. */
  updated_at: string;
  /** The skill the thread is in, kept for follow-ups. Lapses when the thread goes idle. */
  active_skill: string | null;
  /** For a routine chat, the routine it belongs to; null once the routine is deleted. */
  scheduled_task_id?: string | null;
  /** In the chat list only. */
  last_message?: ThreadPreview | null;
  /** In the chat list only. */
  message_count?: number | null;
}

/**
 * A skill from `GET /skills`, the same for every user. The app draws its menu from this
 * alone, so a skill added on the server appears without an app release.
 */
export interface Skill {
  slug: string;
  title: string;
  tagline: string;
  /** A glyph key; `skillIcon()` has a fallback for one this build does not know. */
  icon: string;
  /** What the message field says while the skill is on. */
  placeholder: string;
  /** Prompts to try, tapped into the message field. */
  examples: string[];
  /** Names of the apps that make it better. None is required. */
  apps: string[];
}

/** The skill a message was part of. */
export interface SkillNote {
  slug: string;
  title: string;
}

export type ChatRole = "user" | "assistant";

export type BrowserPreviewStatus =
  | "running"
  | "completed"
  | "failed"
  | "login_required";

/** A cloud browser the assistant used. `live_view_url` shows it while it runs. */
export interface BrowserPreview {
  run_id: string;
  session_id: string | null;
  live_view_url: string | null;
  task: string;
  status: BrowserPreviewStatus;
}

/** An app the user has to connect before the assistant can use it. */
export interface ConnectLink {
  toolkit: string;
  tool_name: string;
  connect_url: string;
}

/**
 * once: on `start_date`. weekly: on `weekdays`. monthly: on `day_of_month` (a shorter
 * month runs on its last day). interval: every `interval_hours` from `start_date` at
 * `local_time`.
 */
export type ScheduleFrequency =
  | "once"
  | "daily"
  | "weekly"
  | "monthly"
  | "interval";

export type Weekday =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export type ScheduleDelivery =
  | "chat"
  | "slack"
  | "email"
  | "calendar"
  | "notion"
  | "teams"
  | "discord";

export type ProposalStatus = "pending" | "confirmed" | "dismissed";

/** A schedule the assistant proposed. It exists only once the user confirms it. */
export interface ScheduleProposal {
  title: string;
  original_prompt: string;
  task: string;
  frequency: ScheduleFrequency;
  /** HH:MM, 24-hour, in the proposal's timezone. */
  local_time: string;
  weekdays?: Weekday[] | null;
  /** Proposals made before weekdays became a list name one day. */
  weekday?: Weekday | null;
  day_of_month?: number | null;
  /** YYYY-MM-DD. */
  start_date?: string | null;
  interval_hours?: number | null;
  timezone: string;
  delivery: ScheduleDelivery;
  delivery_target: string | null;
  summary: string;
  status: ProposalStatus;
  scheduled_task_id: string | null;
}

/** `skipped`: the slot was not run (missed by too much, or an earlier run was going). */
export type ScheduleRunStatus = "running" | "succeeded" | "failed" | "skipped";

/** Marks a message that delivered the result of a scheduled run. */
export interface ScheduledRunNote {
  scheduled_task_id: string;
  run_id: string;
  status: ScheduleRunStatus;
}

/** What the app shows beside a message. */
/** A file sent with a user message. The file itself is not kept on the server. */
export interface AttachmentNote {
  name: string;
  media_type: string;
  size_bytes: number;
}

/** Marks a reminder the user set; a sensitive one's text is not in the message. */
export interface ReminderNote {
  memory_id: string;
  sensitive: boolean;
}

/** Marks a daily brief; `follow_ups` were due yesterday and are still open. */
export interface BriefNote {
  day: string;
  follow_ups: { memory_id: string; content: string }[];
}

/** One of the user's files attached to a draft; Send attaches exactly this file. */
export interface DraftAttachment {
  document_id: string;
  title: string;
  file_name: string;
  media_type: string;
  size_bytes: number;
}

/** A review card for a prepared job application email. */
export interface JobApplicationDraft {
  /** The job post the draft answers, when there is one. */
  linkedin_post_url?: string | null;
  recipient_email: string;
  subject: string;
  body: string;
  company?: string | null;
  role_title?: string | null;
  delivery_app: string;
  send_tool_slug: string;
  send_arguments: Record<string, unknown>;
  /** The user's files sent with the email (older drafts have none). */
  attachments?: DraftAttachment[];
  status: "pending" | "sending" | "sent" | "failed" | "dismissed";
  error_message?: string | null;
  sent_at?: string | null;
}

/** A product shown as a card, checked against the page it came from by the backend. */
export interface OfferNote {
  product: string;
  /** As the source writes it. `null` when it could not be confirmed. */
  price?: string | null;
  /** The shop's domain, such as amazon.in. Empty for a screenshot. */
  seller: string;
  url?: string | null;
  /** Read from the page by the backend, never from the model. */
  availability: 'in_stock' | 'out_of_stock' | 'unknown';
  source: 'page' | 'search' | 'browser' | 'screenshot';
  checked_at: string;
  /** Zoop's recommendation. */
  pick?: boolean;
}

export type AppActionStatus =
  | "pending"
  | "running"
  | "done"
  | "failed"
  | "declined"
  | "expired";

/**
 * A change in one of the user's apps, held until they tap Approve. The server built
 * `fields` from the action's real arguments and runs exactly those: show every field in
 * full, never the model's description of it.
 */
export interface AppAction {
  id: string;
  app: string;
  app_name: string;
  tool_slug: string;
  /** What the action does, such as "Send email". */
  title: string;
  fields: { label: string; value: string }[];
  /** The user's files sent with the action. */
  attachments: DraftAttachment[];
  arguments: Record<string, unknown>;
  status: AppActionStatus;
  error_message?: string | null;
  created_at: string;
  finished_at?: string | null;
}

export interface MessageMetadata {
  browser_preview?: BrowserPreview | null;
  connect_link?: ConnectLink | null;
  job_application_draft?: JobApplicationDraft | null;
  app_actions?: AppAction[] | null;
  follow_up?: FollowUpNote | null;
  workout?: WorkoutNote | null;
  schedule_proposal?: ScheduleProposal | null;
  scheduled_run?: ScheduledRunNote | null;
  attachments?: AttachmentNote[] | null;
  reminder?: ReminderNote | null;
  brief?: BriefNote | null;
  skill?: SkillNote | null;
  offers?: OfferNote[] | null;
}

/** A memory a message is evidence for. */
export interface SavedMemory {
  memory_id: string;
  title: string;
  memory_type: string;
  /** `active` once accepted (by the user or on its own); `proposed` while in To review. */
  status: MemoryStatus;
}

export interface ChatMessage {
  id: string;
  thread_id: string;
  role: ChatRole;
  content: string;
  metadata: MessageMetadata;
  created_at: string;
  updated_at: string;
  /**
   * On the user's messages in a listed page: what was remembered from them. Chats are read
   * for memories a few minutes after they go quiet, so this fills in on a later load.
   */
  saved_memories?: SavedMemory[];
}

export interface CreateThreadBody {
  title?: string;
}

/** Images (jpeg, png, gif, webp) and PDFs; at most 3 files of 5 MB each by default. */
export type AttachmentMediaType =
  | "image/jpeg"
  | "image/png"
  | "image/gif"
  | "image/webp"
  | "application/pdf";

export interface AttachmentInput {
  name: string;
  media_type: AttachmentMediaType;
  /** Base64 of the file's bytes, without a `data:` prefix. */
  data: string;
}

export interface SendMessageBody {
  /** May be empty when files are attached or a skill is named. */
  content: string;
  /** IANA timezone of the user, used for the time and for schedules. */
  timezone: string;
  attachments?: AttachmentInput[];
  /** A skill's slug, for this message and its follow-ups. */
  skill?: string;
}

// --- Reply stream (`POST /threads/{id}/messages`, NDJSON) -------------------------------

/** The server stored the user's message. */
export interface TurnStartedEvent {
  type: "turn_started";
  user_message: ChatMessage;
}

export interface TextDeltaEvent {
  type: "text_delta";
  text: string;
}

export interface ToolStartedEvent {
  type: "tool_started";
  tool: string;
  /** Human-readable activity, e.g. "Browsing the web". */
  label: string;
}

export interface BrowserEvent {
  type: "browser";
  browser_preview: BrowserPreview;
}

export interface ConnectLinkEvent {
  type: "connect_link";
  connect_link: ConnectLink;
}

/** The stored assistant reply. */
export interface FinalEvent {
  type: "final";
  message: ChatMessage;
}

export interface StreamErrorEvent {
  type: "error";
  error_code: string;
  message: string;
}

export type ChatStreamEvent =
  | TurnStartedEvent
  | TextDeltaEvent
  | ToolStartedEvent
  | BrowserEvent
  | ConnectLinkEvent
  | FinalEvent
  | StreamErrorEvent;

// --- Schedules -------------------------------------------------------------------------

/** `completed`: a one-time schedule whose moment has come. */
export type ScheduleStatus = "active" | "paused" | "cancelled" | "completed";

export type ScheduleRunTrigger = "schedule" | "manual";

export interface Schedule {
  id: string;
  title: string;
  original_prompt: string;
  task: string;
  frequency: ScheduleFrequency;
  /** HH:MM, 24-hour, in the schedule's timezone. */
  local_time: string;
  /** Weekly: the days it runs on, in order. Empty otherwise. */
  weekdays: Weekday[];
  day_of_month: number | null;
  /** YYYY-MM-DD: the day a one-time schedule runs, or an interval's first day. */
  start_date: string | null;
  interval_hours: number | null;
  timezone: string;
  delivery: ScheduleDelivery;
  delivery_target: string | null;
  status: ScheduleStatus;
  next_run_at: string | null;
  /** The next few runs, so the phone can alert without being opened. */
  upcoming_runs?: string[];
  /** The next run as YYYY-MM-DDTHH:MM in the schedule's timezone. */
  next_run_local: string | null;
  last_run_at: string | null;
  last_run_status: ScheduleRunStatus | null;
  last_run_summary: string | null;
  last_run_error: string | null;
  run_count: number;
  source_thread_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScheduleRun {
  id: string;
  scheduled_task_id: string;
  trigger: ScheduleRunTrigger;
  status: ScheduleRunStatus;
  scheduled_for: string | null;
  started_at: string;
  finished_at: string | null;
  summary: string | null;
  error_code: string | null;
  error_message: string | null;
  chat_message_id: string | null;
}

/** The fields of a schedule's rule. Only those its frequency uses are sent. */
export interface ScheduleRuleBody {
  frequency: ScheduleFrequency;
  /** HH:MM, 24-hour, in `timezone`. */
  local_time: string;
  /** IANA timezone. */
  timezone: string;
  weekdays?: Weekday[] | null;
  day_of_month?: number | null;
  /** YYYY-MM-DD. */
  start_date?: string | null;
  interval_hours?: number | null;
}

export interface CreateScheduleBody extends ScheduleRuleBody {
  title: string;
  /** What to do on each run, written as an instruction. */
  task: string;
  delivery?: ScheduleDelivery;
  delivery_target?: string | null;
}

/** A finished scheduled run. */
export interface ActivityItem {
  run_id: string;
  scheduled_task_id: string;
  title: string;
  trigger: ScheduleRunTrigger;
  status: ScheduleRunStatus;
  summary: string | null;
  error_message: string | null;
  delivery: ScheduleDelivery;
  finished_at: string | null;
  /** The thread the result was posted to, when it went to chat. */
  thread_id: string | null;
  chat_message_id: string | null;
}

/** Only the fields sent change. A rule change needs only the fields that differ. */
export interface UpdateScheduleBody extends Partial<ScheduleRuleBody> {
  title?: string;
  task?: string;
  delivery?: ScheduleDelivery;
  delivery_target?: string | null;
  status?: ScheduleStatus;
}

export interface ConfirmProposalResult {
  message: ChatMessage;
  schedule: Schedule;
}

// --- App connections -------------------------------------------------------------------

export type ToolConnectionStatus =
  | "not_connected"
  | "pending"
  | "connected"
  | "failed"
  | "revoked";

export interface ToolAction {
  name: string;
  description: string;
}

/** A connectable app with the signed-in user's connection status. */
export interface Tool {
  slug: string;
  name: string;
  description: string;
  category: string;
  logo_url: string;
  actions: ToolAction[];
  status: ToolConnectionStatus;
  connected_label: string | null;
  connected_email: string | null;
  connected_at: string | null;
  last_checked_at: string | null;
}

export interface ConnectToolBody {
  callback_url?: string;
}

export interface ConnectToolResult {
  tool: Tool;
  /** Open this to authorize the app. `null` when the app was already connected. */
  connect_url: string | null;
}

// --- Documents (files Zoop reads) ---------------------------------------------------

/** PDFs, Word documents, and text files. */
export type DocumentMediaType =
  | "application/pdf"
  | "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  | "text/plain"
  | "text/markdown";

/** A file the user uploaded for Zoop to read when relevant. Only its text is kept. */
export interface UserDocument {
  id: string;
  title: string;
  file_name: string;
  media_type: string;
  size_bytes: number;
  /** Zoop reads it for applications and questions about the user's work. */
  is_resume: boolean;
  /** How the text was read. */
  extraction: "text_layer" | "docx" | "plain_text" | "vision";
  text_chars: number;
  page_count: number | null;
  /** Whether the file itself is kept, so Zoop can attach it and the app can open it.
   * False for files uploaded before files were kept: uploading the same file keeps it. */
  has_file: boolean;
  created_at: string;
  updated_at: string;
}

/** A document's original file. */
export interface DocumentFile {
  name: string;
  media_type: string;
  /** Base64 of the file's bytes. */
  data: string;
}

export interface UploadedDocument extends UserDocument {
  /** False when the same file was uploaded before. */
  created: boolean;
}

export interface DocumentDetail extends UserDocument {
  /** The text Zoop reads, as kept. */
  text: string;
}

export interface UploadDocumentBody {
  name: string;
  media_type: DocumentMediaType;
  /** Base64 of the file's bytes, without a `data:` prefix. */
  data: string;
}

// --- Saved links (/me/links) ------------------------------------------------------------

export type LinkKind = "resume" | "portfolio" | "linkedin" | "github" | "website" | "other";

/** A link Zoop shares for the user, such as their resume on Google Drive. */
export interface SavedLink {
  id: string;
  url: string;
  title: string;
  kind: LinkKind;
  created_at: string;
  updated_at: string;
}

export interface SavedLinkResult extends SavedLink {
  /** False when the address was saved before; its title and kind were updated. */
  created: boolean;
}

export interface SaveLinkBody {
  /** A web address; https:// is added when no scheme is given. */
  url: string;
  title?: string | null;
  /** Guessed from the title and the site when not given. */
  kind?: LinkKind | null;
}

// --- Gym (ADR-077) ----------------------------------------------------------------------

export type GymMeasure = 'weight' | 'body' | 'time' | 'cardio';
export type WorkoutFeel = 'strong' | 'okay' | 'rough';

/** A day's training as logged in chat, shown under the reply. */
export interface WorkoutNote {
  on: string;
  title: string;
  exercises: { name: string; summary: string }[];
  records?: string[];
  next?: string | null;
}

export interface WorkoutSetBody {
  reps?: number | null;
  weight_kg?: number | null;
  rpe?: number | null;
  duration_seconds?: number | null;
  distance_m?: number | null;
}

export interface WorkoutTarget {
  text: string;
  why: string;
  sets: number;
  weight_kg: number | null;
  reps: number | null;
  duration_seconds: number | null;
  distance_m: number | null;
}

export interface GymPoint {
  day: string;
  value: number;
  label: string;
  /** Its place in that session, counting from 0. */
  order?: number;
}

export interface GymLift {
  key: string;
  name: string;
  measure: GymMeasure;
  points: GymPoint[];
  best_label: string;
  best_day: string;
  estimated_max_kg: number | null;
  change_label: string | null;
  improving: boolean | null;
  last_day: string;
  last_summary: string;
  next: WorkoutTarget | null;
  sessions: number;
  area: string;
}

export interface GymNote {
  kind: string;
  title: string;
  detail: string;
  prompt: string;
  exercise_key: string | null;
}

export interface GymWeek {
  days: { day: string; trained: boolean; is_today: boolean }[];
  sessions: number;
  sets: number;
  volume_kg: number;
  volume_change_percent: number | null;
  weeks_running: number;
}

export interface GymSessionSummary {
  on: string;
  title: string;
  summary: string;
  exercises: number;
  sets: number;
  feel: WorkoutFeel | null;
  areas: string[];
}

export interface GymBodyTrend {
  latest_kg: number;
  latest_on: string;
  change_label: string | null;
  points: { day: string; weight_kg: number }[];
}

export interface GymOverview {
  today: string;
  week: GymWeek;
  notes: GymNote[];
  lifts: GymLift[];
  recent: GymSessionSummary[];
  total_sessions: number;
  body: GymBodyTrend | null;
  height_cm: number | null;
  weeks: { start: string; sessions: number; sets: number; volume_kg: number }[];
  areas: { area: string; sets: number }[];
}

export interface GymKnownLift {
  key: string;
  name: string;
  measure: GymMeasure;
  area: string;
  last_day: string;
  last_summary: string;
  next: WorkoutTarget | null;
}

export interface GymDay {
  on: string;
  title: string | null;
  areas: string[];
  volume_kg: number;
  set_count: number;
  exercises: {
    key: string;
    name: string;
    measure: GymMeasure;
    area: string;
    sets: WorkoutSetBody[];
    summary: string;
  }[];
  feel: WorkoutFeel | null;
  note: string | null;
  body_weight_kg: number | null;
  records: { key: string; name: string; label: string }[];
  known: GymKnownLift[];
  starts: { on: string; title: string; summary: string; keys: string[]; names: string[] }[];
  catalog: { key: string; name: string; measure: GymMeasure; group: string; area: string }[];
}

export interface GymDayBody {
  exercises: { name: string; sets: WorkoutSetBody[] }[];
  feel: WorkoutFeel | null;
  note: string | null;
}

export interface GymExerciseDetail {
  lift: GymLift;
  history: { on: string; summary: string; best_label: string | null; feel: WorkoutFeel | null }[];
}

// --- Your story (ADR-078) ---------------------------------------------------------------

export interface StoryMoment {
  id: string;
  title: string;
  category: string;
  day: string;
  people: string[];
}

export interface Story {
  headline: string;
  summary: string | null;
  count: number;
  days_with_moments: number;
  people: string[];
  on_this_day: StoryMoment | null;
  days: { day: string; moments: StoryMoment[] }[];
}

// --- The owner console (ADR-078) --------------------------------------------------------

export interface OwnerOverview {
  people: number;
  active_today: number;
  active_week: number;
  messages_today: number;
  messages_month: number;
  cost_today_usd: number;
  cost_month_usd: number;
  failed_calls_today: number;
  push_devices: number;
  days: { day: string; active: number; messages: number }[];
  features: { key: string; label: string; people: number; events: number; adoption: number }[];
  insights: Record<string, string>[];
}

export interface OwnerPerson {
  id: string;
  email: string | null;
  name: string | null;
  joined_at: string;
  last_seen: string | null;
  closed: boolean;
  messages_today: number;
  messages_month: number;
  cost_month_usd: number;
  memories: number;
  workouts: number;
  daily_limit: number | null;
}

export interface AccessEntry {
  email: string;
  locked: boolean;
  is_owner: boolean;
  added_at: string | null;
  joined: boolean;
}

export interface AccessView {
  entries: AccessEntry[];
  invite_only: boolean;
}

// --- The usual week (ADR-079) -----------------------------------------------------------

export type WeekdayName =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';

export interface UsualBlock {
  label: string;
  /** HH:MM, local. */
  start: string;
  end: string;
  days: WeekdayName[];
}

export interface DayPlan {
  on: string;
  /** No blocks means free all day. */
  blocks: { label: string; start: string; end: string }[];
}

export interface UsualWeek {
  blocks: UsualBlock[];
  /** Dates from today on that differ from the usual week. */
  days?: DayPlan[];
}

export interface ChatImportProgress {
  done: number;
  failed: number;
  waiting: number;
  memories: number;
}

export interface ChatImportView {
  id: string;
  file_name: string;
  status: 'previewed' | 'queued';
  participants: { name: string; messages: number; conversations: number }[];
  message_count: number;
  all_conversations: number;
  first_message_at: string | null;
  last_message_at: string | null;
  owner_name: string | null;
  unit_count: number | null;
  progress?: ChatImportProgress | null;
}
