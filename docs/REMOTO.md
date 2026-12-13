# Remote-Modus: claude.ai und Handy

Im Remote-Modus läuft moodle-student-bridge als Webserver, den du auf **claude.ai** als *benutzerdefinierten Connector*
einträgst. So nutzt du ihn im Browser und in der **Claude-App am Handy**, in der Cloud auch bei ausgeschaltetem Computer.

> Dein Claude-Tarif muss **benutzerdefinierte Connectoren** erlauben.

## So funktioniert es

```
claude.ai / App ──HTTPS──▶ dein Server (moodle-student-bridge --http) ──▶ dein Moodle
                  URL mit geheimem Schlüssel      dein Token bleibt hier
```

- Der Server ist **nur für dich**. Dein Moodle-Token liegt nur dort und geht nie an claude.ai.
- Die URL enthält einen langen **geheimen Schlüssel**. Wer sie kennt, kann dein Moodle lesen:
  **Behandle sie wie ein Passwort.**

## 1. Schlüssel erzeugen

Im Projektordner (siehe [Installation](../README.md#installieren)):

```bash
node src/index.js --http --nueva-clave
```

Trage die ausgegebene Zeile `MOODLE_REMOTO_CLAVE=…` in deine `.env` ein.

## 2. Wo soll es laufen?

### Möglichkeit A: dein Computer mit Tunnel (zum Ausprobieren)

```bash
npm run remoto
```

```bash
cloudflared tunnel --url http://localhost:3000
```

`cloudflared` nennt dir eine Adresse wie `https://etwas.trycloudflare.com`. Dein Connector ist dann
`https://etwas.trycloudflare.com/mcp/<MOODLE_REMOTO_CLAVE>`. Die Adresse ändert sich bei jedem Start.

### Möglichkeit B: Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Fafnir125/moodle-student-bridge)

1. Lege ein Konto bei [Render](https://render.com) an und klicke auf den Knopf.
2. Render fragt nach `MOODLE_URL`, `MOODLE_TOKEN` und `MOODLE_REMOTO_CLAVE`. Übernimm sie aus deiner `.env`.
3. Danach läuft dein Server unter `https://<name>.onrender.com`. Die öffentliche Adresse wird automatisch erkannt.
4. Dein Connector: `https://<name>.onrender.com/mcp/<MOODLE_REMOTO_CLAVE>`.

> Im kostenlosen Tarif schläft der Dienst nach etwa 15 Minuten ohne Nutzung ein. Die erste Frage danach kann 30–60 s dauern.

### Möglichkeit C: andere Cloud oder eigener Server mit Docker

Setze diese Variablen **als Secrets**:

| Variable | Wert |
|---|---|
| `MOODLE_URL` | `https://moodle.deine-hochschule.de` |
| `MOODLE_TOKEN` | dein Token |
| `MOODLE_REMOTO_CLAVE` | der Schlüssel aus Schritt 1 |
| `MOODLE_TZ` | z. B. `Europe/Berlin` |
| `MOODLE_REMOTO_URL_PUBLICA` | `https://mein-moodle.example.de` (für Dateilinks) |
| `MOODLE_REMOTO_HOSTS` | deine Domain, z. B. `mein-moodle.example.de` (zusätzlicher Schutz) |

```bash
docker build -t moodle-student-bridge .
```

```bash
docker run -p 3000:3000 --env-file .env moodle-student-bridge
```

Der Container läuft ohne Root-Rechte, bietet `/salud` für Statusprüfungen und lauscht auf `PORT`.

## 3. In claude.ai verbinden

1. claude.ai → **Einstellungen → Connectoren → Benutzerdefinierten Connector hinzufügen**.
2. Name `Moodle`, URL `https://deine-domain/mcp/<MOODLE_REMOTO_CLAVE>`.
3. Fertig. Frag zum Beispiel: *„Was muss ich diese Woche abgeben?“*

## Dateien am Handy

Der Server sieht keine Dateien auf deinem Handy und kann dort nichts speichern. Downloads laufen über **temporäre Links**
im Chat, Abgaben direkt in Moodle.

**Herunterladen** (`descargar_materiales`, `leer_archivo`, Kalender als `.ics`): Beim Öffnen des Links holt dein Server
die Datei aus Moodle und reicht sie weiter. Das Token steht nie im Link. Links gelten **einmal** und **15 Minuten**.

**Abgeben:**

1. *„Ich möchte meinen Bericht im Physikprojekt abgeben“*: Claude gibt dir den 📤-Link zur Aufgabe in Moodle.
2. Öffne ihn, melde dich bei Bedarf an und lade die Datei **in Moodle** hoch. Es gelten die Regeln von Moodle.
3. Danach kannst du fragen: *„Prüfe, ob meine Abgabe angekommen ist.“*

Text lässt sich mit Schreibmodus direkt aus dem Chat abgeben. Nutzt deine Hochschule **„Meine Dateien“**, kannst du eine
Datei auch dort hochladen und sagen: *„Gib Datei X aus meinen Dateien ab.“*

## Token erneuern, ohne die Einstellungen anzufassen

Läuft das Token ab, sagen dir die Werkzeuge Bescheid. Bitte Claude dann: **„Verbinde Moodle“**. Du bekommst einen Link
(15 min, einmal nutzbar) zur Seite **Moodle verbinden** auf deinem Server.

- **Microsoft, Google oder anderes SSO:** Die Seite hat einen Anmeldeknopf. Danach will Moodle die App über einen Link
  `moodlemobile://token=…` öffnen. Kopiere ihn (in Chrome und Edge: F12 → Konsole, Meldung *Failed to launch
  'moodlemobile://…'*) und füge ihn auf der Seite ein. Das geht nur an einem Computer.
- **Anmeldename und Passwort:** Die Seite fragt danach. Das Passwort wird nur genutzt, um das Token zu holen, und nicht
  gespeichert.
- Meldest du dich mit einem **anderen Konto** an, wird das abgelehnt, außer du setzt das Häkchen dafür.

Das neue Token gilt **sofort**. Damit es Neustarts übersteht:

- **Render:** Erstelle einen API-Schlüssel und trage ihn als `RENDER_API_KEY` ein. ⚠ Er gibt Zugriff auf dein ganzes
  Render-Konto; speichere ihn nur dort.
- **Docker:** `MOODLE_DATOS=/datos` mit dauerhaftem Volume (gespeichert wird in `token.json`).
- Ohne beides gilt es bis zum nächsten Neustart.

Die Seite gibt es auch unter `https://deine-domain/conectar/<MOODLE_REMOTO_CLAVE>`. Die URL des Connectors bleibt gleich.

## Unterschiede

| | Lokal | Remote |
|---|---|---|
| Lesen, Anwesenheit, Schnellbefehle | ✅ | ✅ |
| `descargar_materiales` | speichert in Downloads | 🔗 Link zum ZIP und zu jeder Datei |
| `leer_archivo` | Text + speichert in Downloads | Text + 🔗 Link zum Original |
| `.ics` exportieren | speichert die Datei | 🔗 Link oder Abo |
| Dateien abgeben | Pfade auf deinem Computer oder eigene Moodle-Dateien | 📤 Link zur Abgabe oder eigene Moodle-Dateien |
| Schreibmodus | `MOODLE_ESCRITURA=1` | zusätzlich `MOODLE_REMOTO_ESCRITURA=1` |
| Eingeschränkter Modus | drei Einstellungen | zusätzlich `MOODLE_REMOTO_ESCRITURA=1` und `MOODLE_REMOTO_RESTRINGIDO=1` |

## Sicherheit

- **Standardmäßig nur Lesen.** Schreiben braucht **zwei** Variablen und für jede Aktion Vorschau und Bestätigung.
- Ein falscher Schlüssel ergibt dieselbe 404-Seite wie jede unbekannte Adresse.
- Höchstens 120 Anfragen pro Minute und IP (`MOODLE_REMOTO_LIMITE`), 1 MB pro Anfrage.
- Sitzungen enden nach 30 Minuten ohne Nutzung.
- Protokolle enthalten weder den Schlüssel (außer einem temporären) noch Inhalte.
- Teile Download-Links nicht, solange sie gültig sind.
- Ist die URL bekannt geworden: `MOODLE_REMOTO_CLAVE` ändern, neu starten, Connector anpassen. Im Zweifel auch das
  Moodle-Token erneuern.

## Variablen

| Variable | Zweck |
|---|---|
| `MOODLE_REMOTO_CLAVE` | Geheimer Schlüssel der URL (mindestens 32 Zeichen) |
| `MOODLE_REMOTO_URL_PUBLICA` | https-Adresse deines Servers für Dateilinks (bei Render, Railway und Fly automatisch) |
| `PORT` / `MOODLE_REMOTO_PUERTO` | Port (Standard 3000) |
| `HOST` / `MOODLE_REMOTO_HOST` | Schnittstelle (Standard `127.0.0.1`, in Containern `0.0.0.0`) |
| `MOODLE_REMOTO_HOSTS` | Erlaubte Domains (Schutz vor DNS-Rebinding) |
| `MOODLE_REMOTO_LIMITE` | Anfragen pro Minute und IP (Standard 120) |
| `RENDER_API_KEY` | Speichert das erneuerte Token in Render |
| `MOODLE_DATOS` | Dauerhafter Ordner für das erneuerte Token |
| `MOODLE_REMOTO_ESCRITURA` | `1` erlaubt Schreiben (zusätzlich zu `MOODLE_ESCRITURA=1`) |
| `MOODLE_REMOTO_RESTRINGIDO` | `1` erlaubt den eingeschränkten Modus |
