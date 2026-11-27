/**
 * Zoop - Mock Data Datasets
 *
 * Centralized initial state mocks for:
 * 1. Chat conversation messages & Zoop AI responses
 * 3. Pre-built prompt idea templates for one-tap agent execution
 * 4. Scheduled autonomous goals and background tasks
 * 5. Third-party workspace connectors
 */

import {
    ChatMessage,
    ConnectorItem,
    TaskGoalItem,
} from "@/types";

// Re-export all types for convenience
export * from "@/types";

/**
 * Initial seed messages presented when opening the main chat screen.
 */
export const INITIAL_CHAT_MESSAGES: ChatMessage[] = [
  {
    id: "msg-1",
    sender: "user",
    text: "I want to start a health goal",
    timestamp: "3:35 PM",
  },
  {
    id: "msg-2",
    sender: "agent",
    text: "I'd love to help with that. In your own words, what would this health goal be about — what's the change you'd want to see?",
    timestamp: "3:35 PM",
  },
];

/**
 * Pre-configured scheduled agent check-ins displayed in Tasks tab.
 */
export const TASK_GOALS: TaskGoalItem[] = [
  {
    id: "task-1",
    title: "Morning Health & Workout Check-in",
    schedule: "Every day @ 8:00 AM",
    status: "active",
    runsCount: 28,
  },
  {
    id: "task-2",
    title: "Evening Reflection & Habit Log",
    schedule: "Every day @ 9:00 PM",
    status: "active",
    runsCount: 34,
  },
  {
    id: "task-3",
    title: "Weekly Focus Sprint Review",
    schedule: "Every Sunday @ 6:00 PM",
    status: "active",
    runsCount: 8,
  },
];

/**
 * Pre-configured third-party tools with connection state in Settings.
 */
export const SETTINGS_CONNECTORS: ConnectorItem[] = [
  {
    id: "conn-1",
    name: "Google Workspace",
    description: "Gmail, Calendar events & Google Drive sync",
    iconBg: "#4285F4",
    connected: true,
    category: "Productivity",
    accountEmail: "rahul.s@gmail.com",
  },
  {
    id: "conn-2",
    name: "Notion",
    description: "Automate databases, docs, and habit trackers",
    iconBg: "#000000",
    connected: true,
    category: "Workspace",
    accountEmail: "rahul.notion.so",
  },
  {
    id: "conn-3",
    name: "GitHub",
    description: "Pull request reviews, issue triage & commits",
    iconBg: "#24292E",
    connected: true,
    category: "Developer",
    accountEmail: "github.com/rahulsana",
  },
  {
    id: "conn-4",
    name: "Slack",
    description: "Channel agent summary & urgent notifications",
    iconBg: "#4A154B",
    connected: true,
    category: "Messaging",
    accountEmail: "Team Workspace",
  },
  {
    id: "conn-5",
    name: "Linear",
    description: "Track issues, sprint cycles and product roadmap",
    iconBg: "#5E6AD2",
    connected: false,
    category: "Developer",
  },
  {
    id: "conn-6",
    name: "Figma",
    description: "Inspect design tokens, frame comments & assets",
    iconBg: "#F24E1E",
    connected: false,
    category: "Design",
  },
  {
    id: "conn-7",
    name: "X (Twitter)",
    description: "Scan timelines, trends, and post drafts",
    iconBg: "#1DA1F2",
    connected: false,
    category: "Social",
  },
];
