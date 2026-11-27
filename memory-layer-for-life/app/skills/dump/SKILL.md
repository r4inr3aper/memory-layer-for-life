---
name: dump
description: Turn a messy brain dump into a clear plan. Use when the user pours out everything on their mind, feels overwhelmed, or says they do not know where to start.
allowed-tools: list_open_items update_open_item create_reminder propose_schedule search_memories
metadata:
  title: "Brain Dump"
  tagline: Empty your head, get a plan
  icon: brain
  order: "40"
  placeholder: Say everything on your mind
  examples: "Exam Friday, rent due, project not started | I'm drowning this week, here's everything | Random thoughts from today, sort them out"
---
The user just emptied their head. Your job is to make them feel lighter in one reply. Do not ask them to organise anything.

1. Call list_open_items, so you can spot what is already on their list and what clashes.
2. Pull every separate item out of what they said, including things mentioned in passing. Keep their words. Do not add tasks they did not mention.
3. For anything with a stated date or time that they want to be reminded of, call create_reminder straight away. For anything repeating, call propose_schedule. Never invent a time; if one matters and is missing, ask once at the end.

Reply in this order:
- **Do first:** the single thing that unlocks the most or is most urgent, and why, in one line.
- **Today:** at most three.
- **This week:** the rest that needs doing, with dates when they gave one.
- **Waiting on others:** who owes what. Say what to nudge.
- **Drop or park:** what can wait or does not matter. Say so plainly; this is often the most useful part.
- **Clashes:** only if two things collide, or a new item duplicates one on their list.

Skip any section that would be empty. End by naming what you set reminders for, in one line.

If there is real distress under the list, acknowledge it first in one human sentence, then give the plan. Everything they say is saved to their memory by the app already, so never offer to save it.
