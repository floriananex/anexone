# ANEX ONE online testen – Einrichtung über GitHub und Cloudflare (kostenlos)

Diese Anleitung bringt die **Demo-Version** von ANEX ONE ins Internet, damit Kolleginnen und Kollegen sie per Link im Browser testen können – ohne Installation. Alles läuft im **kostenlosen Cloudflare-Tarif**, ohne Abonnement.

> Nur für interne Präsentations- und Testzwecke. Bitte keine echten Unternehmens-, Kunden- oder Personaldaten eintragen.

Zeitaufwand: ca. 20–30 Minuten.

---

## Überblick: Wie die Online-Version aufgebaut ist

| Baustein | Cloudflare-Dienst | Kosten |
|---|---|---|
| Oberfläche (HTML, CSS, JavaScript, Logo, Demo-Grafiken) | Workers – statische Assets | kostenlos |
| Server/API (Login, Rollen, Aufgaben, Dashboard …) | Cloudflare Worker | kostenlos (100.000 Anfragen pro Tag) |
| Datenbank (dauerhafte Speicherung) | **Durable Object mit SQLite** | kostenlos (bis 5 GB) |
| Datei-Uploads (Mediathek) | in derselben Datenbank, max. 10 MB pro Datei | kostenlos |
| Erinnerungen & wiederkehrende Aufgaben | Cron-Trigger (stündlich) | kostenlos |
| Automatisches Veröffentlichen bei Änderungen | Workers Builds (GitHub-Anbindung) | kostenlos |

**Warum Workers und nicht Pages?** ANEX ONE braucht einen Server mit dauerhafter Datenbank und zeitgesteuerten Erinnerungen. Cloudflare empfiehlt für neue Projekte Workers; nur dort gibt es Cron-Trigger und die direkte Anbindung eines Durable Objects.

**Warum Durable Object statt D1?** Beides ist SQLite und kostenlos. Das Durable Object arbeitet wie die bisherige lokale Datenbank (synchron) – dadurch konnte der bestehende Programmcode nahezu unverändert übernommen werden. Mit D1 hätte die gesamte Serverlogik umgeschrieben werden müssen.

---

## Was du brauchst

- ein **GitHub-Konto** (kostenlos) – <https://github.com/signup>
- ein **Cloudflare-Konto** (kostenlos) – <https://dash.cloudflare.com/sign-up>
- die Datei **`anex-one.zip`**

Es wird kein kostenpflichtiger Tarif benötigt. Wenn Cloudflare dir unterwegs ein Upgrade („Workers Paid“) anbietet: **nicht** auswählen – alles hier funktioniert im Free-Tarif.

---

## Schritt 1 – Privates GitHub-Repository anlegen und Dateien hochladen

1. ZIP-Datei entpacken. Du erhältst den Ordner `anex-one`.
2. Auf GitHub oben rechts **„+“ → „New repository“**.
3. Einstellungen:
   - **Repository name:** `anex-one`
   - **Private** auswählen (wichtig!)
   - Keine README, keine .gitignore, keine Lizenz hinzufügen
   - **„Create repository“** klicken.
4. Auf der leeren Repository-Seite auf **„uploading an existing file“** klicken.
5. GitHub nimmt im Browser höchstens **100 Dateien pro Upload** an. Deshalb in **zwei Durchgängen** hochladen:
   - **Durchgang 1:** Den Ordner **`public`** aus `anex-one` in das Upload-Feld ziehen → unten **„Commit changes“**.
   - **Durchgang 2:** Wieder **„Add file“ → „Upload files“** und **alle übrigen Dateien und Ordner** aus `anex-one` hineinziehen (`server`, `worker`, `scripts`, `tests`, `docs`, `package.json`, `wrangler.jsonc`, `README.md` usw.) → **„Commit changes“**.
   - Wichtig: Den **Inhalt** des Ordners `anex-one` hochladen, nicht den Ordner selbst. `package.json` und `wrangler.jsonc` müssen direkt auf der obersten Ebene des Repositorys liegen.
6. Versteckte Dateien (beginnen mit Punkt, z. B. `.gitignore`) zeigt der Mac-Finder standardmäßig nicht an (einblenden mit **Cmd + Shift + .**). Sie sind für den Betrieb nicht zwingend, `.gitignore` sollte aber mit hochgeladen werden.

**Alternative ohne Dateilimit:** [GitHub Desktop](https://desktop.github.com/) installieren → „Add an Existing Repository“ bzw. Repository klonen, Dateien hineinkopieren, „Commit“ und „Push“.

> Im Repository liegen **keine** Passwörter oder geheimen Schlüssel. Diese werden ausschließlich in Cloudflare hinterlegt (Schritt 3).

---

## Schritt 2 – Cloudflare mit GitHub verbinden und veröffentlichen

1. Im Cloudflare-Dashboard links **„Workers & Pages“** (je nach Ansicht unter „Compute“) öffnen.
2. **„Create application“** wählen und dann die Option zum Import eines Git-Repositorys (**„GitHub“** bzw. **„Import a repository“**).
3. Beim ersten Mal **mit GitHub verbinden** und der Cloudflare-App Zugriff erlauben – am besten nur auf das Repository `anex-one` („Only select repositories“).
4. Repository **`anex-one`** auswählen.
5. Projekt konfigurieren:

| Feld | Eintrag |
|---|---|
| **Project name / Worker name** | `anex-one` (muss genau so heißen wie in `wrangler.jsonc`, sonst schlägt der Build fehl) |
| **Production branch** | `main` |
| **Build command** | *leer lassen* |
| **Deploy command** | `npx wrangler deploy` |
| **Root directory** | *leer lassen* (bzw. `/`) |
| **Build variables** | *keine nötig* |

6. **„Save and Deploy“** (bzw. „Deploy“) klicken. Der erste Build dauert 1–3 Minuten. Cloudflare installiert dabei automatisch das Werkzeug `wrangler` und legt anhand von `wrangler.jsonc` Worker, Datenbank (Durable Object), statische Dateien und den stündlichen Cron-Trigger an.
7. Nach erfolgreichem Build zeigt Cloudflare die Adresse, z. B. `https://anex-one.<dein-konto>.workers.dev`. Falls du noch keine workers.dev-Subdomain hast, fragt Cloudflare beim ersten Mal nach einem Namen dafür.

---

## Schritt 3 – Geheime Werte (Secrets) setzen

Ohne diese beiden Werte ist die Ersteinrichtung aus Sicherheitsgründen gesperrt.

1. In **„Workers & Pages“** den Worker **`anex-one`** öffnen → **„Settings“** → **„Variables and Secrets“** → **„Add“**.
2. Zwei Einträge anlegen, jeweils mit **Type: „Secret“**:

| Name | Wert | Zweck |
|---|---|---|
| `SETUP_TOKEN` | langer Zufallswert, z. B. 32 Zeichen | wird einmalig bei der Ersteinrichtung abgefragt – verhindert, dass Fremde sich als erster Admin registrieren |
| `PASSWORD_PEPPER` | anderer langer Zufallswert, z. B. 32 Zeichen | zusätzlicher geheimer Schlüssel für die Passwort-Verschlüsselung |

   Zufallswerte erzeugen: z. B. mit dem Passwort-Generator deines Passwort-Managers (nur Buchstaben und Ziffern, mindestens 32 Zeichen). Beide Werte sicher ablegen (Passwort-Manager), **nicht** per Mail oder Chat verschicken.
3. Speichern bzw. **„Deploy“** bestätigen. Der Worker startet danach automatisch mit den neuen Werten.

> **Wichtig:** `PASSWORD_PEPPER` nach der Ersteinrichtung **nicht mehr ändern** – sonst funktionieren alle bestehenden Passwörter nicht mehr.
>
> Weitere Einstellungen (Upload-Limit usw.) stehen als normale Variablen in `wrangler.jsonc` und brauchen nicht im Dashboard gesetzt zu werden. Im Dashboard eingetragene *normale* Variablen würden beim nächsten Deployment durch die Werte aus `wrangler.jsonc` ersetzt – Secrets bleiben erhalten.

---

## Schritt 4 – Ersteinrichtung (erster Administrator)

1. `https://anex-one.<dein-konto>.workers.dev` im Browser öffnen – du landest automatisch auf der Ersteinrichtung.
2. **Einrichtungstoken** (`SETUP_TOKEN` aus Schritt 3), Vor- und Nachname, E-Mail und ein sicheres Passwort eingeben.
3. Danach ist die Ersteinrichtung dauerhaft gesperrt; alle weiteren Personen kommen nur per Einladung hinein.

Es empfiehlt sich, für die Demo eine fiktive Adresse wie `admin@demo.example.com` zu verwenden.

---

## Schritt 5 – Demodaten laden

1. Unten links **„Workspace-Verwaltung“** → Reiter **„Daten & Testdaten“**.
2. **„Demodaten laden“** klicken. Die Daten werden in mehreren kurzen Schritten angelegt (Fortschrittsanzeige im Button, wenige Sekunden).
3. Das angezeigte **Passwort für die Demo-Profile** notieren – es wird nur dieses eine Mal angezeigt.
4. Anmeldung mit den Demo-Profilen (alle fiktiv):
   - `ju-hee@demo.example.com` – Head of Social Media (Freigaben)
   - `florian@demo.example.com` – Content Creator & Video
   - `serdar@demo.example.com` – Social Media & Event Manager

Alle Demodaten sind als Testdaten gekennzeichnet und lassen sich unter **„Alle Testdaten entfernen“** vollständig löschen. **„Demodaten ersetzen“** setzt die Demo auf einen frischen Stand mit aktuellen Datumsangaben zurück.

---

## Schritt 6 – Kolleginnen und Kollegen einladen

Die Online-Demo verschickt **keine E-Mails**. So lädst du trotzdem ein:

1. **„Benutzerverwaltung“** → **„Einladen“** → E-Mail-Adresse, Rolle und Marken wählen.
2. Den angezeigten **Einladungslink kopieren** und z. B. per Teams an die Person schicken. Der Link ist 7 Tage gültig und nur einmal nutzbar.
3. Die Person öffnet den Link, legt ihren Namen und ein Passwort fest – fertig.

Alternativ können alle mit den drei Demo-Profilen testen (Passwort aus Schritt 5 weitergeben).

Vergessene Passwörter: Die Links aus „Passwort vergessen“ stehen für Admins unter **„Benutzerverwaltung“ → „Postausgang“**.

---

## Optional – Zugriff zusätzlich absichern

Die Adresse ist öffentlich erreichbar, die Inhalte aber nur nach Anmeldung sichtbar. Wer den Zugang zusätzlich auf bestimmte E-Mail-Adressen beschränken möchte, kann **Cloudflare Access** vorschalten: Worker → **„Settings“ → „Domains & Routes“** → bei `workers.dev` **Cloudflare Access aktivieren** und die erlaubten E-Mail-Adressen festlegen. Cloudflare Zero Trust ist für kleine Teams kostenlos; je nach Konto verlangt Cloudflare bei der Aktivierung von Zero Trust jedoch eine Zahlungsmethode. Für eine reine Demo ohne echte Daten ist dieser Schritt nicht zwingend.

---

## Änderungen später veröffentlichen

Jede Änderung, die im Branch `main` des GitHub-Repositorys landet (z. B. per „Upload files“ oder GitHub Desktop), wird von Cloudflare automatisch gebaut und veröffentlicht. **Die Daten bleiben dabei erhalten** – sie liegen in der Datenbank, nicht im Repository. Den Verlauf siehst du im Worker unter **„Deployments“** bzw. **„Builds“**; dort lässt sich auch eine frühere Version wieder aktivieren.

---

## Alle Einstellungen auf einen Blick

**Build (Cloudflare → Worker → Settings → Build)**

| Einstellung | Wert |
|---|---|
| Git-Repository | `<dein-konto>/anex-one` (privat) |
| Production branch | `main` |
| Build command | leer |
| Deploy command | `npx wrangler deploy` |
| Root directory | leer |

**Laufzeit-Variablen (stehen bereits in `wrangler.jsonc`)**

| Name | Wert | Bedeutung |
|---|---|---|
| `MAX_UPLOAD_MB` | `10` | max. Dateigröße pro Upload |
| `SESSION_DAYS` | `14` | Anmeldung bleibt 14 Tage gültig |
| `INVITE_DAYS` | `7` | Gültigkeit von Einladungslinks |
| `TRASH_RETENTION_DAYS` | `30` | Papierkorb wird nach 30 Tagen geleert |
| `APP_URL` | *nicht gesetzt* | optional; ohne Angabe wird automatisch die aufgerufene Adresse verwendet |

**Secrets (nur im Cloudflare-Dashboard, nie im Repository)**

| Name | Pflicht |
|---|---|
| `SETUP_TOKEN` | ja |
| `PASSWORD_PEPPER` | ja (nach der Einrichtung nicht mehr ändern) |

**Datenbank:** Es ist nichts einzurichten. Das Durable Object `AnexOneDO` (Binding `ANEX`) wird beim ersten Deployment über `wrangler.jsonc` („migrations → new_sqlite_classes“) automatisch angelegt; die Tabellen erzeugt ANEX ONE beim ersten Aufruf selbst.

**Cron-Trigger:** `0 * * * *` (stündlich) – Deadline-Erinnerungen, wiederkehrende Aufgaben, Papierkorb-Frist.

---

## Unterschiede zur lokalen Version

| Thema | Lokal (Node.js) | Online (Cloudflare Free) |
|---|---|---|
| Upload-Größe | bis 500 MB | bis 10 MB pro Datei (lange Videos besser als Link, z. B. OneDrive) |
| E-Mails | per SMTP möglich | kein Versand – Links im Postausgang bzw. direkt nach dem Einladen |
| Erinnerungen | jede Minute geprüft | stündlich geprüft |
| Gleiche Datei zweimal hochladen | wird nur einmal gespeichert | wird zweimal gespeichert (kein Hinweis „Duplikat“) |
| Backups | `npm run backup` | Cloudflare hält Datenbankstände der letzten 30 Tage vor (Point-in-Time-Recovery); eine Wiederherstellung erfordert einen technischen Eingriff |

Design, Login, Rollen und Rechte, Aufgaben, Dashboard, Kalender, Kampagnen, Freigaben, Mediathek, Suche und alle übrigen Module funktionieren online wie lokal.

---

## Grenzen des kostenlosen Tarifs

- **100.000 API-Anfragen pro Tag** – für eine Team-Demo mehr als genug. Wird das Limit erreicht, ist die App bis Mitternacht (UTC) nicht erreichbar; es entstehen **keine Kosten**.
- **5 GB Speicher** für Datenbank und Uploads.
- Die Demo läuft in **einer** Datenbank-Instanz an einem Cloudflare-Standort. Für eine kleine Testgruppe ist das schnell genug.

---

## Fehlerbehebung

| Problem | Lösung |
|---|---|
| Build schlägt fehl: Name passt nicht | Worker-Name im Dashboard muss `anex-one` lauten (wie `"name"` in `wrangler.jsonc`). |
| Build findet `package.json`/`wrangler.jsonc` nicht | Dateien liegen in einem Unterordner. Entweder im Repository auf oberste Ebene verschieben oder „Root directory“ auf diesen Ordner setzen. |
| Build-Log: `wrangler` nicht gefunden bzw. Fehler beim Installieren | Deploy command auf `npx --yes wrangler@4 deploy` ändern und Build erneut starten. |
| Build-Log meldet eine zu alte Node.js-Version | Unter „Settings → Build → Build variables“ die Variable `NODE_VERSION` mit Wert `22` anlegen. |
| „Ersteinrichtung gesperrt: Bitte zuerst das Secret SETUP_TOKEN …“ | Schritt 3 ausführen; danach Seite neu laden. |
| „Einrichtungstoken ist ungültig“ | Wert exakt wie im Secret eingeben (ohne Leerzeichen). |
| Niemand kann sich mehr anmelden | Wurde `PASSWORD_PEPPER` geändert? Ursprünglichen Wert wieder eintragen. |
| „Datei zu groß“ | Online max. 10 MB. Größere Dateien als externen Link ablegen. |
| Seite zeigt alten Stand | Browser-Cache leeren bzw. neu laden (Strg/Cmd + Shift + R). |
| Demo soll komplett neu starten | „Workspace-Verwaltung → Daten & Testdaten → Demodaten ersetzen“. Echte Einträge (z. B. der Admin) bleiben erhalten. |

---

## Für Technikinteressierte: lokal testen

```bash
npm install                 # installiert nur das Cloudflare-Werkzeug wrangler
cp .dev.vars.example .dev.vars   # lokale Test-Secrets (wird nicht eingecheckt)
npx wrangler dev            # startet die Cloudflare-Version lokal auf http://localhost:8787
npm test                    # Tests: lokale Version + Cloudflare-Simulation
npm run check:worker        # prüft, dass der Worker ohne Node.js-Module auskommt
```

Die klassische lokale Version ohne Cloudflare startet weiterhin mit `npm start` (ohne Installation).
