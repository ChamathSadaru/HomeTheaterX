# HomeTheaterX AI control

## App settings

Settings -> ChatGPT Audio Control lets you save a public HTTPS MCP URL and copy
it. Unsaved changes cannot be copied. Clear the field and save to remove it.
URLs with credentials, query tokens or local IP addresses are rejected.
The Settings URL field is connection information only, not a server/tunnel launch
control or automatic account linking. Saved URLs remain explicitly unverified.

The companion now includes a single-owner OAuth mode with consent/pairing,
SDK authorization-code + PKCE validation, DCR, scoped audience-bound opaque
tokens, expiring codes, rotating refresh tokens, and revocation. Registration
accepts HTTPS chatgpt.com callbacks only. This is a personal development flow,
not a multi-user production identity service. Clients and access/refresh tokens
are saved atomically in a Windows DPAPI encrypted file bound to the Windows user
and public origin, so restarting with the same URL preserves registrations.
Pending consent forms and unused authorization codes expire on a restart; start
the sign-in flow again in that case. A new tunnel hostname requires a new connection.
https://developers.openai.com/plugins/build/auth

This optional companion exposes five MCP tools: get_audio_status, list_profiles,
set_volume, set_mute and apply_profile. It uses the running desktop HTTP API;
no Windows audio libraries are loaded into the MCP process.

## Local installation and verification

In this checkout, the SDK has already been installed in the ignored .mcp-deps
directory and verified with the Codex bundled Python runtime. You can launch:

```powershell
.\scripts\Start-MCP.ps1
```

The launcher does not install anything, create a tunnel or modify audio by itself.
For an ordinary standalone installation outside Codex, use the virtual environment below.

Use Python 3.11 or newer. In the project directory:

```powershell
python -m venv .venv-mcp
.\.venv-mcp\Scripts\python.exe -m pip install -r requirements-mcp.txt
.\.venv-mcp\Scripts\python.exe mcp_server.py
```

The default transport is stdio. An idle process with no terminal output is normal:
an MCP client must launch it and exchange protocol messages. Start HomeTheaterX
separately. Its default backend is http://127.0.0.1:5000; if the app selected a
different port, pass --backend-url http://127.0.0.1:5001 (or its actual port).

## ChatGPT connection

For this checkout, the official signed cloudflared executable is installed in
tools/cloudflared.exe. Start HomeTheaterX, then:

```powershell
.\scripts\Start-ChatGPT-MCP.ps1
```

This creates a temporary Cloudflare HTTPS tunnel to the loopback MCP port only,
starts the OAuth companion with that public origin, and saves its URL to the
running app's Settings. If the desktop app has not loaded the new source, restart
it first. The script prints the actual public /mcp URL. The tunnel requires no
OpenAI API key. Cloudflare Quick Tunnels are development-only, not stable hosting.

In ChatGPT Plugins -> Add custom MCP server, paste the URL and choose OAuth.
Use dynamic client registration/automatic discovery when available; do not invent
a client ID/secret. Inspect its tools. When sign-in opens, use Show pairing key
in HomeTheaterX Settings on this laptop, copy that key into the approval form,
and select Allow audio control. Never send the pairing key in a chat message.
The key is stored encrypted with Windows DPAPI for the current Windows user,
and is returned by the desktop API only to loopback clients. Its storage cannot
be downloaded as a static asset. The pairing key is not a Google/OpenAI password.

Test get_audio_status first. Account/custom-plugin access and mobile-client
availability still need to be verified in your actual ChatGPT account.

To stop the connection:

```powershell
.\scripts\Stop-ChatGPT-MCP.ps1
```

Background processes are tracked in ignored .mcp-private/processes.json. The
stop script checks process start times before stopping their trees. Tunnel logs
and the encrypted pairing key live in that ignored directory. A new tunnel URL
requires editing/recreating your ChatGPT connection. Use a named tunnel/domain
and an established identity provider for a multi-user production release.

https://developers.openai.com/api/docs/guides/secure-mcp-tunnels
https://developers.openai.com/plugins/deploy/connect-chatgpt

OpenAI Secure MCP Tunnel remains an alternative for accounts with the required
tunnel access. That option uses a tunnel ID instead of the public URL. Do not
publish the desktop app's port 5000.

## Optional HTTP transport

For clients that support Authorization headers:

```powershell
$env:HTX_MCP_TOKEN = 'your-unique-random-secret-at-least-32-characters'
.\.venv-mcp\Scripts\python.exe mcp_server.py --transport streamable-http
```

Address: http://127.0.0.1:8000/mcp. All HTTP requests require
Authorization: Bearer <HTX_MCP_TOKEN>. This listener binds only to loopback.
Use a cryptographically random secret, never the example text. Keep it out of
source control and chat. Bare bearer authentication is not a complete ChatGPT
OAuth integration: use the --public-origin OAuth mode above for ChatGPT.

## Behaviour and limits

* Master volume and mute appear through the existing WebSocket hardware poll
  (about 300 ms); profiles also broadcast profile_changed and reconnect snapshots.
* Profile tools alter existing soundstage channel/master volume profiles. They
  do not implement new EQ effects, Dolby activation or night compression.
* No installer, restart, arbitrary command, device-switch or config-write tool
  is exposed. Muting is explicit and repeat-safe. Requests are serialized in
  this companion, though a user can still change controls concurrently in the UI.
* Status returns an allowlist of fields, with no access tokens or full config.
* The laptop must be awake, online, and running the app and tunnel. Stop the
  companion/tunnel to revoke AI control. This version is opt-in, separately run;
  it is not yet included in the desktop EXE or installer.

Run tests with python -m unittest discover -s tests -v. Hardware checks should
be done on the intended PC; tests use a fake API and do not change your speakers.
