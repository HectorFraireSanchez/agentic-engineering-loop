# Installation and command reference

The repository contains editable sources. Changes here take effect only after copying the affected files into the host application's configuration.

| Source | Per-user destination |
|---|---|
| [`opencode/commands/`](../opencode/commands/) | `~/.config/opencode/commands/` |
| [`opencode/go/`](../opencode/go/) | `~/.config/opencode/go/` |
| [`opencode/agents/`](../opencode/agents/) | `~/.config/opencode/agents/` |
| [`codex/skills/`](../codex/skills/) | `~/.codex/skills/` |
| [`skills/`](../skills/) | `~/.agents/skills/` |

Use your configured OpenCode path if it differs. On Windows, `~` is your user profile. Review the files and back up any colliding names outside the discovery directories before replacing them. Keep each named skill folder intact so its references, scripts, and metadata remain available.

## OpenCode

Install the OpenCode command files, runner directory, subagents, and shared skills using the table. In particular, keep `commands/go.md` and `go/` under the same config root. Use `/reload` if OpenCode has not picked up changes.

`/go` needs OpenCode V2, Node.js 22+, Git, and Docker running Linux containers. Install a verification image with the project tools and dependencies already available offline. For example, `docker pull node:24-bookworm-slim` prepares the image used by the included demo. The [runner guide](../opencode/go/README.md) describes executable discovery, host configuration, and model options.

| Commands | Use |
|---|---|
| `/constraints [check\|guard\|ratchet]` | Establish or check the project's quality bar |
| `/spec`, `/plan` | Define a change and break it into verifiable work |
| `/build`, `/build auto`, `/test` | Build one task, build the plan, or run a focused test workflow |
| `/review`, `/code-simplify`, `/a11y`, `/webperf` | Review or run a targeted quality pass |
| `/ship` | Review release readiness and rollback |
| `/go <request>` | Coordinate approval, separated implementation and review, and evidence |

Installing the adapted `review.md` shadows OpenCode's built-in review command. Some companion workflows use other tooling, such as a browser or the Chrome DevTools MCP server.

## Codex

Copy named folders from `codex/skills/` and their shared workflow dependencies from `skills/`. Open a new Codex session and invoke a skill by name, for example `$plan <request>`, `$build auto`, or `$go <request>`. The wrapper metadata marks these skills for explicit invocation. `$go` uses the prompt-driven workflow; it does not provide the OpenCode runner's enforced isolation.

## Update, roll back, or uninstall

Replace only the named command files, agent files, or skill folders you installed. Move an installed folder aside before copying a replacement to avoid merging old and new files. To roll back, restore the corresponding files from your backup. To uninstall only the OpenCode `/go` runner, remove the installed `commands/go.md` and `go/` pair. If you installed Codex `$go`, remove its installed `go` skill folder separately. Keep shared skills still used by other workflows.

Upstream updates are manual. See the repository's [attribution](../README.md#attribution-and-license) for the relationship to the original skills.
