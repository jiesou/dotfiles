---
name: easyeda-cli
description: >-
  USE when working with `lceda-pro` CLI for PCB/SCH.
---

# EasyEDA Pro Command-Line Client

Besides the graphical interface, the EasyEDA Pro desktop client ships with a command-line client (CLI) and a local bridge service. They let you control a running editor from a script, or let an AI coding assistant drive the editor directly.

> The CLI and the extension API are still evolving. Command names, options, and API signatures may change between client versions. This document therefore stays short: it explains the concepts and how to discover commands at runtime. Whenever help output differs from this document, **trust the help output of the installed version**.

### Requirements

| Item | Description |
| --- | --- |
| Product | EasyEDA Pro **desktop client** v4.1.70 or above (the latest version is recommended). The browser / online edition does not support sessions or the bridge |
| Executable | `easyeda-pro` (international) or `lceda-pro` (mainland China); the same binary starts the GUI and serves the CLI |
| Installation | The CLI is built into the client and needs no separate installation. Download from the [client download page](https://easyeda.com/page/download); specific versions are available from the [client release history](https://prodocs.easyeda.com/en/faq/client-version.html) |

The installer normally adds the executable directory to `PATH`. If the command is not found, add the directory to `PATH` or use the full path to the executable.

### Capabilities

- Open and create projects, and manage multiple editor windows (sessions);
- Execute JavaScript inside the editor, and therefore call any [extension API](https://prodocs.easyeda.com/en/api/reference/pro-api.html);
- Capture a **framed** screenshot of a region — zoom in and hide pours/clutter layers first — through `invoke` (see [For AI](./cli-for-ai.md));
- Query the extension API reference and the [design file format reference](./easyeda-format.md);
- Return results as uniform JSON, which is convenient for scripts to parse;
- Run as an [MCP](https://modelcontextprotocol.io/) server, and therefore serve directly as a tool for an AI coding assistant.

### Basic Concepts

The CLI treats a running editor as a programmable backend:

| Concept | Description |
| --- | --- |
| Bridge service | The local service provided by the client process; every CLI command communicates with the editor through it |
| Session | One editor window. A session is created by `open`, which returns the session ID; later commands need that ID |
| Invocation | A piece of JavaScript executed inside a given session through `invoke` |
| Response envelope | Every command returns the same JSON structure. Only the top-level `ok` field needs to be checked; on failure, read the `error` field |

### Discovering Commands

Do not rely on memorized commands. The installed executable documents itself:

1. **List all commands** — run `easyeda-pro --help`. The header prints the exact product version, followed by the full command list.
2. **Search by keyword** — when you are unsure of a name, run `easyeda-pro --search <keyword>`. Keywords are English (for example `session`, `invoke`, `doc`).
3. **Read a command's usage** — every command and subcommand supports `--help`, for example `easyeda-pro <command> --help` or `easyeda-pro <subcommand> --help`. The output gives the usage line, options, defaults, and accepted values.

The built-in `doc` command family serves the editor reference: it can list the API classes, the methods of a class, the full signature of a method, enumerations, and the design-file format field definitions. Start with `easyeda-pro doc --help` and follow the subcommand help from there.

### MCP Server Mode

The CLI can run as an MCP server so that an AI coding assistant can use it directly as a tool. Both the transport options and their parameters are shown by the help output; see `easyeda-pro --mcp --help` for the current syntax.

### Related Documents

- [For AI: Command-Line Client](./cli-for-ai.md) — for AI coding assistants: how to discover commands and read help at runtime;
- [Design File Format](./easyeda-format.md) — the V3 design file format behind `.eprj3` / `.epro2` projects.

