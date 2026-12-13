# Andere KI-Programme (Gemini, ChatGPT, Ollama, VS Code …)

moodle-student-bridge ist ein gewöhnlicher **MCP-Server** und läuft mit jedem Client, der das
[Model Context Protocol](https://modelcontextprotocol.io) spricht. Am besten getestet ist Claude.

## Zwei Wege

| | **Lokal** (stdio) | **Remote** (HTTP) |
|---|---|---|
| Wie es läuft | Der Client startet es auf deinem Computer | Auf deinem Server, siehe [REMOTO.md](REMOTO.md) |
| Einrichtung | `command: node`, `args: ["/pfad/zu/moodle-student-bridge/src/index.js"]` | URL `https://deine-domain/mcp/<MOODLE_REMOTO_CLAVE>` |
| Geeignet für | Desktop-Programme, Editoren, Terminal | claude.ai, ChatGPT, Handy, Open WebUI |

Für den lokalen Weg musst du das Projekt einmal [herunterladen und installieren](../README.md#installieren). Nötig sind
`MOODLE_URL` und `MOODLE_TOKEN`; stehen sie in der `.env` im Projektordner, kannst du den Block `env` unten weglassen.
Alle Einstellungen: [README](../README.md#einstellungen).

> Das npm-Paket `moodle-student-bridge` (Aufruf mit `npx`) ist das **spanische Original**, nicht diese Fassung.

> **Windows:** Schreibe den Pfad mit doppelten Schrägstrichen, z. B. `"C:\\Projekte\\moodle-student-bridge\\src\\index.js"`.

## Überblick

| Client | Lokal | Remote | Schnellbefehle |
|---|---|---|---|
| Claude Desktop / Claude Code / claude.ai | ✅ | ✅ | ✅ |
| ChatGPT (Web und App) | – | ✅ | – |
| Gemini CLI | ✅ | ✅ | ✅ |
| VS Code (GitHub Copilot) | ✅ | ✅ | ✅ |
| Cursor / Windsurf | ✅ | ✅ | je nach Version |
| LM Studio | ✅ | ✅ | – |
| Open WebUI (Ollama u. a.) | – | ✅ | – |
| Ollama im Terminal (`ollmcp`, oterm) | ✅ | ✅ | – |
| OpenAI Codex CLI | ✅ | – | – |

Zeigt dein Client keine Schnellbefehle (`/semana` …), bitte einfach in Worten darum: „Plane meine Woche mit Moodle.“

---

## Gemini CLI

Datei `~/.gemini/settings.json`:

```json
{
  "mcpServers": {
    "moodle": {
      "command": "node",
      "args": ["/pfad/zu/moodle-student-bridge/src/index.js"],
      "env": {
        "MOODLE_URL": "https://moodle.deine-hochschule.de",
        "MOODLE_TOKEN": "dein_token",
        "MOODLE_TZ": "Europe/Berlin"
      }
    }
  }
}
```

Remote:

```json
{
  "mcpServers": {
    "moodle": { "httpUrl": "https://deine-domain/mcp/<MOODLE_REMOTO_CLAVE>", "timeout": 60000 }
  }
}
```

Prüfen mit `gemini mcp list`.

## ChatGPT (Web und App)

ChatGPT nutzt nur **Remote-Server**; richte zuerst den [Remote-Modus](REMOTO.md) ein.

1. Einstellungen → **Apps und Konnektoren** → **Erweitert** → **Entwicklermodus** einschalten, falls verlangt.
2. Konnektor **erstellen**: Name `Moodle`, URL `https://deine-domain/mcp/<MOODLE_REMOTO_CLAVE>`, **keine
   Authentifizierung** (der geheime Schlüssel steckt in der URL).
3. Im Chat aktivieren und fragen: *„Was muss ich diese Woche abgeben?“*

Menüs und Tarife ändern sich oft; im Zweifel hilft die
[Anleitung von OpenAI](https://developers.openai.com/api/docs/guides/developer-mode).

## VS Code (GitHub Copilot, Agentenmodus)

Datei `.vscode/mcp.json`:

```json
{
  "servers": {
    "moodle": {
      "type": "stdio",
      "command": "node",
      "args": ["/pfad/zu/moodle-student-bridge/src/index.js"],
      "env": { "MOODLE_URL": "https://moodle.deine-hochschule.de", "MOODLE_TOKEN": "${input:moodle-token}" }
    }
  },
  "inputs": [{ "id": "moodle-token", "type": "promptString", "description": "Moodle-Token", "password": true }]
}
```

Über `inputs` fragt VS Code das Token einmal ab und speichert es verschlüsselt.
Remote: `"moodle": { "type": "http", "url": "https://deine-domain/mcp/<MOODLE_REMOTO_CLAVE>" }`.

## Cursor, Windsurf und LM Studio

Gleiches Format wie bei Gemini CLI (`mcpServers`):

- **Cursor:** `~/.cursor/mcp.json`
- **Windsurf:** `~/.codeium/windsurf/mcp_config.json`
- **LM Studio:** Reiter *Program* → *Install* → *Edit mcp.json*

Remote: `"moodle": { "url": "https://deine-domain/mcp/<MOODLE_REMOTO_CLAVE>" }`.

## Ollama und lokale Modelle

Ollama führt Modelle aus, ist aber **selbst kein MCP-Client**. Du brauchst eine Oberfläche dazu.

**Open WebUI** (nur HTTP): Starte den Server auf deinem Computer mit `npm run remoto`. Füge in Open WebUI (ab v0.6.31) in
den Admin-Einstellungen unter *External Tools* eine Verbindung vom Typ **MCP (Streamable HTTP)** hinzu, nicht „OpenAPI“.
URL: `http://127.0.0.1:3000/mcp/<MOODLE_REMOTO_CLAVE>`. Läuft Open WebUI in Docker, nimm
`http://host.docker.internal:3000/…` und starte den Server mit `HOST=0.0.0.0`.

**Im Terminal** mit [`ollmcp`](https://pypi.org/project/mcp-client-for-ollama/): Es nimmt eine JSON-Datei mit
`mcpServers` oder die Remote-URL.

Wähle ein Modell, das gut mit Werkzeugen umgeht (z. B. Qwen 2.5/3 oder Llama 3.1+).

## OpenAI Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.moodle]
command = "node"
args = ["/pfad/zu/moodle-student-bridge/src/index.js"]
env = { MOODLE_URL = "https://moodle.deine-hochschule.de", MOODLE_TOKEN = "dein_token" }
```

---

## Sicherheit mit anderen Programmen

- **Schreibmodus:** Jede Aktion braucht Vorschau und Code, und der Server weist das Modell an, nie ohne deine Zustimmung
  zu bestätigen. **Ob es sich daran hält, hängt vom Modell ab.** Lass den Schreibmodus bei kleinen oder wenig getesteten
  Modellen **aus**.
- **Token und Schlüssel** öffnen dein Moodle. Lege sie nie in Dateien ab, die du hochlädst.
- Die Remote-URL mit Schlüssel ist wie ein Passwort, auch bei ChatGPT, Open WebUI und Gemini.

## Testen ohne KI

Der [MCP Inspector](https://github.com/modelcontextprotocol/inspector) zeigt die Werkzeuge und ruft sie direkt auf:

```bash
npx @modelcontextprotocol/inspector node src/index.js
```

Klappt etwas nicht, frag nach `estado_conexion`.
