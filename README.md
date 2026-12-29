# monitor

Watches a script in the background, as the Monitor tool of Claude Code does: every line the script prints reaches the chat as an event while the assistant goes on with other work. It works with any chat provider that can run console commands.

| | |
|---|---|
| Category | `system` |
| Commands | `monitor` |
| Skill | [skills/monitor/SKILL.md](skills/monitor/SKILL.md), how an assistant uses it |
| Depends on | `core` (text kit), `chat` (`currentChat`, `postToChat`), `rules` (`resolvePolicy`); optional: `project` (the isolated projects; without it nothing but `/tmp` is writable) |
| Data | none (`.yenarules`: `[deny export] @**`) |

## Commands

| Command | Agent policy | What it does |
|---|---|---|
| `monitor start <description> <script>` | confirm | Starts the script; `--timeout` (5m unless given, at most 30m), `--net` (an assistant's run asks the user each time) |
| `monitor list` | safe | The monitors, running and over |
| `monitor read <id>` | safe | The last lines (`--lines`, 100 unless given), stderr too |
| `monitor wait <id>` | safe | Waits for the next events and prints them (`--timeout`, 1m unless given, at most 9m) |
| `monitor stop <id>` | safe | Stops it; no notice follows |

`monitor` runs in the background service, so a monitor outlives the window.

## Events

- One line on stdout is one event; lines within 200 ms come together. stderr is only kept for `monitor read`.
- The end of the script (exit code), the deadline and a stop for too many lines give one notice.

| Limit | Value |
|---|---|
| Lines in one message | 50 (the last ones are sent) |
| Characters in a line | 2000 |
| Lines kept | the last 1000 |
| Too many lines, the script is stopped | over 500 in 10 seconds |
| Monitors running at once | 8 |

## Delivery

A monitor belongs to the chat whose assistant started it (the current one when the user did), and ends with it. Its events are messages of the type `event`, a chat's follow-ups (chat's `docs/subchats.md`).

| State of the chat | What happens to an event |
|---|---|
| Idle | It arrives as a new message, which starts a turn |
| Working | It arrives between the steps (`steer`) |
| Working, but the provider has no `steer`, or a question waits for the user | It is kept until the turn goes on or ends |
| Follow-ups started 10 turns since the user's last message, or the user stopped a turn | It is kept until the user writes |
| Takes no events | `monitor start` says so, and the assistant takes the events with `monitor wait`, inside a turn the user started |

Which chats take events:

- The provider decides (`admitSend('event')`), at the start and at every event. On an API key the limit of 10 turns does not count.
- Claude chats do, on a subscription too, as Claude Code's own Monitor tool; a Grok chat only on an API key.
- A chat that runs in its window, without yena's service, needs an API key (`admitSend('module')`).
- A module chat (a profile) does not either.

Events are marked as a script's output, not the user's words. They are stripped of control characters and passed through the chat's redaction.

## Sandbox

Every script, the user's too, runs in bubblewrap. Where bubblewrap cannot start, nothing runs.

- **Files:** the root is read-only. Writable are the isolated projects (`project isolate`) and an empty `/tmp` of its own. `/proc` is empty; yena's data folder is hidden except the isolated projects' docs.
- **Rules:** the rules module says what is closed (`resolvePolicy`), read when the script starts. What a chat has to ask for is closed: `[ask read]` paths cannot be read, `[ask write]` paths cannot be written.
- **Network:** none without `--net`; with it, the network is not limited to certain hosts.
- **Environment:** only `PATH`, the locale, the time zone and a `HOME` in `/tmp`.

The container needs a seccomp profile that lets bubblewrap make its mounts, as the chat's Bash sandbox does.

## Limits and known risks

- A chat that runs in its window without the service: a start binds to the chat used last.
- A file that matches a rule but is made after the start is not closed for the running script.
- Monitors are not kept over a restart of the service or a `mod reload`.
- There is no WebSocket source; a script can connect with `--net`.
- One assistant command runs at a time, so a `monitor wait` holds back the others.

## Logging

`monitor started` {id, timeoutMs, net, push}; `monitor ended` {id, status, events, ms}. No descriptions, scripts or lines.
