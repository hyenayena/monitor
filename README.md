# monitor

Watches a script in the background, as the Monitor tool of Claude Code does: every line the script prints reaches the chat as an event while the assistant goes on with other work. A yena plugin (category `system`) for any chat provider that can run console commands.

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
- A message holds at most 50 lines (then the last ones), a line 2000 characters. The last 1000 lines are kept.
- The end of the script (exit code), the deadline and a stop for too many lines (over 500 in 10 seconds) give one notice.
- At most 8 monitors run at once.

## Delivery

A monitor belongs to the chat that was current when it started, and ends with it.

- An idle chat gets the events as a new message, which starts a turn. A working one gets them between its steps (`steer`); where the provider has no `steer`, or a question waits for the user, they are kept until the turn goes on or ends.
- The provider decides whether its chat takes module messages (`admitSend('module')`), at the start and at every event. A Claude chat on a subscription does not: only an API key chat may be woken by a script. There `monitor start` says so and the assistant takes the events with `monitor wait`, inside a turn the user started.
- A module chat (a profile) takes none either.
- Events are marked as a script's output, not the user's words, stripped of control characters and passed through the chat's redaction.

## Sandbox

Every script, the user's too, runs in bubblewrap; where it cannot start, nothing runs.

- The root is read-only; writable are the isolated projects (`project isolate`) and an empty `/tmp` of its own. `/proc` is empty, yena's data folder is hidden except the isolated projects' docs.
- The rules module says what is closed (`resolvePolicy`), read when the script starts. What a chat has to ask for is closed: `[ask read]` paths cannot be read, `[ask write]` paths cannot be written.
- No network without `--net`; with it, the network is not limited to certain hosts.
- The environment holds only `PATH`, the locale, the time zone and a `HOME` in `/tmp`.

The container needs a seccomp profile that lets bubblewrap make its mounts, as the chat's Bash sandbox does.

## Limits and known risks

- With several chats at work at once, the current chat is the one used last; a start from another one binds to it.
- A file that matches a rule but is made after the start is not closed for the running script.
- Monitors are not kept over a restart of the service or a `mod reload`.
- There is no WebSocket source; a script can connect with `--net`.
- One assistant command runs at a time, so a `monitor wait` holds back the others.

## Logging

`monitor started` {id, timeoutMs, net, push}; `monitor ended` {id, status, events, ms}. No descriptions, scripts or lines.

## Data

None. `.yenarules`: `[deny export] @**`.

## Dependencies

`core` (text kit), `chat` (`currentChat`, `postToChat`), `rules` (`resolvePolicy`), `project` (optional: the isolated projects; without it nothing but `/tmp` is writable).
