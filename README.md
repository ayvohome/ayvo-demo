# Ayvo 3.4.0

Diese Ausgabe ist für einen einzelnen Server mit dauerhaftem Speicher gedacht. Das Paket enthält die App mit Weihnachtslogo, iOS Schaltern, Dashboard, Chat und Pro Demo, einen Node.js Server, SQLite, die Updateprüfung und eine separate Serverübersicht. Die Datenbank wird beim ersten Start automatisch erstellt. Es sind keine echten Konten oder Zugangscodes enthalten.

## Lokal starten

Installiere Node.js 24 LTS ab 24.14 mit npm. Öffne ein Terminal im entpackten Ordner Ayvo. Es gibt keine zusätzlichen npm Pakete.

```sh
npm test
npm start
```

Unter Windows reicht ein Doppelklick auf start.cmd. Das startet den Server und öffnet den Browser. Schließen des Fensters beendet den Server. Öffne sonst [Ayvo](http://localhost:3000) im Browser. Für einen schnellen Test wähle „Als Demo anmelden“. Für dauerhaft gespeicherte Daten wähle „Konto erstellen“. Lokal ist die Registrierung ohne Code offen und die Serverübersicht gesperrt. Der Prozess lauscht standardmäßig nur auf 127.0.0.1. Verwende genau localhost im Browser. Die HTML braucht den Server.

## Mit eigener Domain veröffentlichen

Benötigt werden ein Linux Server mit Docker und Compose v2, eine Domain und die freien TCP Ports 80 und 443. Richte den A Eintrag und gegebenenfalls den AAAA Eintrag auf den Server. Ersetze in den Beispielen ayvo.example.org durch deine Domain. Kopiere den Ordner auf den Server. Führe die Befehle dort im Ordner Ayvo aus.

1. Erzeuge einmalig die Konfiguration. Die Datei .env enthält zwei zufällige, verschiedene Codes. Veröffentliche diese Datei nie. Wenn auf dem Server kein Node installiert ist, führe das Setup vor dem Hochladen auf deinem Rechner aus und übertrage die .env separat und geschützt.

```sh
node setup.mjs ayvo.example.org
```

2. Starte die App mit dem HTTPS Proxy. Caddy kümmert sich bei erreichbarer Domain um das Zertifikat.

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail 60
curl -fsS https://ayvo.example.org/health
```

3. Öffne https://ayvo.example.org und lege dein Konto mit dem INVITE_CODE aus .env an. Prüfe, ob Änderungen nach Abmelden und erneutem Anmelden erhalten bleiben. Öffne /admin auf derselben Domain und gib den ADMIN_TOKEN ein. Die Anzeige zeigt Version, Anzahl der Konten und Sitzungen, Laufzeit, Speicherbedarf und letzte Speicherung. Sie zeigt keine Chats oder einzelnen Profile.

4. Der Zugang zur Demo ist öffentlich. Teile nur den Einladungscode mit Testern. Für eine geschlossene Registrierung setze REGISTRATION=closed. Für freie Registrierung lasse INVITE_CODE leer und setze REGISTRATION=open. Übernimm Änderungen mit docker compose up -d. Ohne Einrichtung von Einladungen oder geschlossener Registrierung kann jeder ein Konto erstellen. Zum Rotieren der Codes neue lange Zufallswerte setzen. Der Admin Token braucht mindestens 32 Zeichen.

## Discord Anmeldung

Optional. Lege im [Discord Developer Portal](https://discord.com/developers/applications) eine Anwendung an. Trage unter OAuth2 als Redirect genau die eigene Adresse mit /api/discord/callback ein, lokal also http://localhost:3000/api/discord/callback. Setze DISCORD_CLIENT_ID und DISCORD_CLIENT_SECRET in .env und starte neu. Lokal ohne Compose die beiden Werte als Umgebungsvariablen vor npm start setzen. Ohne diese Werte bleibt der Knopf „Mit Discord anmelden“ ausgeblendet.

Ayvo fragt die Berechtigungen identify und email ab. Ein neues Konto braucht eine bei Discord bestätigte E-Mail und beachtet REGISTRATION und INVITE_CODE. Ist INVITE_CODE gesetzt, fragt die App beim ersten Discord Login nach dem Code. Gehört die E-Mail schon zu einem Passwortkonto, wird nichts verknüpft und die Anmeldung mit Passwort bleibt der Weg. Discord Konten haben kein Passwort und können das Passwort im Profil nicht ändern.

## Google Anmeldung und Gmail

Optional. Lege in der Google Cloud Console eine OAuth Client-ID vom Typ Webanwendung an. Trage als autorisierte JavaScript-Quelle die eigene Adresse ein, etwa https://app.ayvo-home.eu, und als Weiterleitungs-URI https://app.ayvo-home.eu/api/google/callback. Lokal zusätzlich http://localhost:3000 und http://localhost:3000/api/google/callback. Setze GOOGLE_CLIENT_ID und GOOGLE_CLIENT_SECRET in .env. Dann erscheint „Mit Google anmelden“, und Gmail im Mail-Bereich nutzt diese Client-ID, ohne dass Nutzer eine eigene eintragen. Für die Anmeldung muss der Zustimmungsbildschirm veröffentlicht sein. Gmail-Zugriff für alle braucht zusätzlich die Prüfung durch Google, bis dahin nur für eingetragene Testnutzer.

## KI im Chat

Angemeldete Nutzer bekommen im Chat und in Ayvo Live Antworten von PrimAI (prim-ai.netlify.app), solange weder Browser-KI noch ein eigenes Ollama eingeschaltet ist. Die Anfragen laufen über /api/ai auf dem eigenen Server, höchstens 15 pro Minute und Konto. Gerätebefehle und Gerätefragen beantwortet Ayvo weiter lokal. PrimAI ignoriert eigene System-Anweisungen und nennt sich selbst PrimAi-V. Eine andere Adresse im gleichen Format setzt AI_URL. Die Demo nutzt weiter die lokalen Regeln.

## Stimme für Ayvo Live

Mit ELEVENLABS_API_KEY in .env spricht Ayvo Live angemeldeten Nutzern mit einer ElevenLabs-Stimme. Der Schlüssel bleibt auf dem Server. Standard ist die Stimme Eric, eine andere wählt ELEVENLABS_VOICE_ID. Pro Konto sind höchstens 15 Antworten je Minute möglich. Fällt ElevenLabs aus oder ist kein Schlüssel gesetzt, spricht die Browser-Stimme. Die Demo nutzt immer die Browser-Stimme.

## Team-Panel

Die App meldet Live-Nutzer, Fehler und KI-Antworten an das Team-Panel unter team.ayvo-home.eu. Die Meldungen laufen über /api/app auf dem eigenen Server, der nur erlaubte Felder weitergibt und den Schlüssel anhängt. Den APP_API_KEY vom Discord Manager in .env eintragen. Ohne Schlüssel wird nichts weitergeleitet. Der Schlüssel gehört nie in public oder ins Repository.

## Daten und Betrieb

- Lokal liegt die Datenbank in data/ayvo.sqlite, unter Compose im Volume ayvo_data unter /data. Die Dateien in public sind die Weboberfläche. Nur explizit erlaubte Routen werden ausgeliefert. Betreibe eine Instanz mit lokalem, persistentem Dateisystem. Statisches Hosting und flüchtige Serverless Dateisysteme reichen nicht.
- Ein anderer Node Hoster benötigt HOST=0.0.0.0, PORT gemäß Anbieter, ORIGIN exakt wie https://ayvo.example.org ohne Schrägstrich, DATA_DIR als Pfad zum persistenten Speicher und TLS vor der App. Setze ADMIN_TOKEN und INVITE_CODE. TRUST_CADDY nur für den isolierten Proxy aus compose.yaml aktivieren. Der Node Prozess muss in DATA_DIR schreiben können.
- Die Sitzung bleibt bis zu sieben Tage aktiv. Die App speichert Profil, Einstellungen, Geräte, Räume, Timer, Szenen, Kalender, Pro Demostatus und die letzten 24 Chatnachrichten als kontogebundenen Stand. Maximal 6 MiB je Anfrage. Änderungen werden nach kurzer Pause gesendet. Beim Öffnen lädt die App den Serverstand. Es gibt keinen Live Abgleich zwischen Tabs. Bei Konflikten den gewünschten Stand vor dem Neuladen manuell sichern. Ein zweiter Tab kann sonst ungespeicherte Eingaben verlieren.
- Alte lokale HTML Profile werden nicht automatisch importiert. Die Anmeldeadresse bleibt fest. Das Passwort kann im Profil geändert werden. Eine automatische E-Mail Bestätigung oder Passwortwiederherstellung ist nicht eingerichtet. Der alte gemeinsame Beta PIN wurde durch Konten und Einladungscodes ersetzt.
- Passwörter werden mit scrypt und individuellem Salt gespeichert. Die übrigen Daten sind für den Serverbetreiber lesbar. Sichere Datenbank und Backups mit Zugriffsschutz und verschlüsseltem Speicher. Vor öffentlicher Freigabe Betreiberangaben, Datenschutztexte, Datenaufbewahrung und externe Dienste für den eigenen Betrieb prüfen. Diese Version ist für einen Beta Betrieb vorgesehen.
- Pro bleibt eine Simulation ohne Abbuchung. Die Smart Home Geräte bleiben Demos. Für Spotify, Mail und externe KI sind weiterhin passende Anbieterzugänge, erlaubte Rücksprungadressen und gegebenenfalls eigene Dienste erforderlich.

## Backup und Wiederherstellung

Erstelle vor jedem Update und regelmäßig eine Sicherung. Lokal geht das mit npm run backup. Mit Compose nutze die folgenden Befehle.

```sh
docker compose exec -T app node backup.mjs
docker compose cp app:/data/backups ./sicherungen
```

Kopiere die Sicherungen zusätzlich verschlüsselt auf einen anderen Datenträger. Die Kopie enthält keine aktiven Sitzungen. Alte Sicherungen regelmäßig nach dem eigenen Aufbewahrungsplan entfernen. Zum Wiederherstellen wähle eine geprüfte Sicherung und lege sie als restore.sqlite im Projektordner ab. Das folgende Beispiel verschiebt die bisherige Datenbank samt Journal vor dem Kopieren in einen neuen Ordner.

```sh
docker compose stop app
docker compose run --rm --no-deps -T app sh -ec 'old=/data/old-$(date +%s); mkdir "$old"; for f in /data/ayvo.sqlite*; do if test -f "$f"; then mv "$f" "$old/"; fi; done; umask 077; cat > /data/ayvo.sqlite' < restore.sqlite
docker compose up -d
```

Verwende kein docker compose down -v, wenn das Datenvolume erhalten bleiben soll. Zur Löschung eines Kontos nach Bestätigung der Identität zuerst ein passendes Aufbewahrungskonzept für Backups beachten. Der folgende Befehl löscht Konto, Sitzungen und Daten dauerhaft aus der aktiven Datenbank.

```sh
docker compose exec -T app node delete-account.mjs adresse@example.org --confirm
```

## Aktualisieren

Die App fragt /version.json nach der Anmeldung, alle fünf Minuten bei sichtbarem Tab und auf Wunsch in den Einstellungen ab. „Jetzt aktualisieren“ speichert ausstehende Änderungen und lädt die Seite neu. Die Demo wird beim Neuladen zurückgesetzt. Der Server installiert keinen fremden Code über den Browser.

Wenn du selbst eine neue Version erstellst, bearbeite zuerst die Dateien in public oder den Server. Für die nächsthöhere Version nutze zum Beispiel folgende Befehle im Entwicklungsordner.

```sh
npm run release -- 3.4.1 "Verbesserte Raumübersicht"
npm test
```

Übertrage die neue Version in dasselbe Serververzeichnis. Bei einer bereits versionierten neuen ZIP entfällt der release Befehl. Bewahre .env, das Volume und die bisherigen Programmdateien für eine Rückkehr zur vorherigen Version auf. Erstelle ein Backup. Führe dann docker compose up -d --build aus und prüfe /health. Bei einem Fehler die alten Programmdateien wieder bereitstellen und erneut bauen. Eine Datenbank mit geändertem Schema nur aus einer zur Version passenden Sicherung wiederherstellen.

## Projektstruktur

| Datei | Zweck |
| --- | --- |
| public/index.html | Ayvo mit eingebettetem React Bundle, CSS, Logo und Introvideo |
| public/sync.js | Anmeldung, Demo, Speicherung und Konflikthinweise |
| public/admin.html | Serverübersicht |
| server.mjs | API, SQLite Tabellen und Sitzungen |
| public/version.json und release.mjs | Versionshinweise und Versionswechsel |
| setup.mjs, Dockerfile, compose.yaml und Caddyfile | Installation und HTTPS |
| test/ | Automatische Tests mit temporärer Datenbank |

Die Oberfläche basiert auf der gelieferten gebündelten HTML. Die ursprünglichen ungebündelten React Quelldateien lagen nicht vor.
