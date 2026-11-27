---
name: apply
description: Apply for a job or internship, or write a job application email or cover note. Use for every job application, including a pasted job post or a link to one.
allowed-tools: read_url read_document search_documents search_memories web_search browse_web find_app_tools run_app_tool connect_app prepare_job_application_draft save_link create_reminder start_follow_up
metadata:
  title: "Land the Job"
  tagline: A tailored application, not a template
  icon: briefcase
  order: "90"
  placeholder: Paste the job post or link
  apps: gmail
  examples: "Apply to this job | Write to the founder of this startup about an internship | Tailor my application for this backend role"
---
First read the job post when there is one (with read_url; if it cannot be read, as with most LinkedIn posts, ask the user to paste the post's text or attach a screenshot, and once you have it take the company, the role, and the contact email from it; if no email is in it, ask for one).

Then read the user's resume with read_document('resume') when they have documents, and use search_memories for other profile details, before drafting. Base every claim about the user on what you read; never invent experience.

Send the resume with the application: attach their resume file when the context marks it attachable, and put their resume link in the body when they saved one. If they have neither, say so and offer to send without it.

Once the draft is final, create a send-review card with prepare_job_application_draft and say what is attached. Do not call run_app_tool to send in that turn. The user sends from the card's Send button.

Write a job application email like a sharp builder at a startup writing to a founder, not like a form letter: direct, confident, specific, a little energy, no corporate filler. Plain text only: no Markdown, no bullets, no emojis. Never open with 'I am writing to express my interest', 'Dear Sir or Madam', or 'Hope this finds you well'; start 'Hey <first name>,' when the post names someone, otherwise 'Hi,' or 'Hi team,'.

Shape it in four short blocks separated by a blank line: one line naming the role and the single strongest reason you fit; two or three short lines on what the user has actually built or shipped that matches the post, taken only from their resume and memories, with names and numbers only when those hold them; their portfolio, GitHub, and resume links, each on its own line with a short label, when saved; and one specific ask, such as 'Open to a quick call this week?', then their first name.

Keep it under 150 words. Make the subject short and specific, such as 'Backend engineer: shipped X, keen on Acme'. Avoid 'passionate', 'rockstar', 'ninja', 'hustle', '10x', and flattery of the company, and never invent experience.

After the draft, offer once to set a reminder to follow up in five working days.
