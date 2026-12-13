# Moodle Student Bridge (Remote) · Claude-Plugin (deutsche Fassung)

![Moodle Student Bridge](logo.png)

Dieses Plugin führt auf deinem Computer nichts aus. Es verbindet Claude über HTTPS mit **deinem eigenen**
[Moodle-Student-Bridge](https://github.com/Fafnir125/moodle-student-bridge)-Server, demselben, den du auf claude.ai als
Connector eintragen kannst. Es ist nicht mit Moodle Pty Ltd verbunden.

## Vorher: Server einrichten

Die [Anleitung](https://github.com/Fafnir125/moodle-student-bridge/blob/main/docs/REMOTO.md) zeigt, wie er auf Render oder
auf deinem Computer läuft. Am Ende hast du eine private URL:

```
https://<dein-server>.onrender.com/mcp/<MOODLE_REMOTO_CLAVE>
```

Dein Moodle-Token bleibt auf dem Server; das Plugin sieht es nie.

## Installieren

In Claude Code:

```
/plugin install moodle-student-bridge-remote --marketplace Fafnir125/moodle-student-bridge
```

Claude fragt nach der **URL deines Servers**. Füge sie vollständig ein, samt Schlüssel. Sie wird im sicheren Speicher
deines Systems abgelegt, denn wer sie kennt, kann deinen Server nutzen. Soll lieber alles auf deinem Computer laufen,
installiere `moodle-student-bridge` aus demselben Marketplace.

## Was es tut

- Es verbindet sich nur mit deiner Server-URL. Der Server spricht nur mit deinem Moodle.
- Es wird nur gelesen, außer du hast auf dem Server den Schreibmodus eingeschaltet. Dann braucht jede Änderung Vorschau
  und Bestätigungscode.
- Links zum Herunterladen und zum Erneuern des Tokens gelten einmal und nur wenige Minuten.

[Datenschutz](https://github.com/Fafnir125/moodle-student-bridge/blob/main/PRIVACY.md) ·
[Probleme melden](https://github.com/Fafnir125/moodle-student-bridge/issues) · MIT-Lizenz, Original von MattSeb15
