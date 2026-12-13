# AI work state

Start here, whatever the agent or machine.

1. Read [handover.md](handover.md) first: the user's rules, the current state and the next steps.
2. Use [ai_journal.md](ai_journal.md) as the history: what was changed, why, and how it was tested. Read the sections that matter for the task; the file is long.
3. Check both against the working tree and `git status` before acting. Keep any uncommitted changes you find.
4. When a task is finished:
   - add its details and test results to the end of `ai_journal.md`;
   - **rewrite** the State and Next steps sections of `handover.md` so the next agent can continue;
   - add a rule to `handover.md` when the user gives a new one.
