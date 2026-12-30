import { MAX_DATEI, MAX_DATEIEN, TEIL } from './modell.mjs';

export const anleitung = o => `# LessonPub: Anleitung für Claude

LessonPub (${o}) veröffentlicht Unterrichtsvorbereitungen als statische Dateien: HTML-Präsentationen, kleine HTML-Apps, PDFs samt CSS, JavaScript, Bildern und Tönen. Serverseitiger Code läuft hier nicht.

## Das Wichtigste

- Ein Unterricht ist eindeutig durch **Klasse + Fach + Datum** (z. B. \`1b-26\`, \`Mathe\`, \`2027-01-04\`). Pro Tag gibt es je Klasse und Fach genau einen.
- Ein Upload ist immer das **vollständige Paket**. Gibt es den Unterricht schon, entsteht automatisch die nächste Version. Dateien aus alten Versionen werden nicht übernommen.
- Die Adresse bleibt über alle Versionen gleich und zeigt die neueste: \`${o}/1b-26/mathe/2027-01-04-k7x3/\`. Eine feste Version liegt unter \`…/v2/\`. Das Kürzel am Ende vergibt LessonPub.
- Jeder mit dem Link kann den Unterricht ohne PIN öffnen. Keine Namen oder Fotos von Kindern und keine Zugangsdaten hochladen.
- Neue Unterrichte stehen automatisch auf der **Merkliste**. Das ist die Auswahl, die an der Tafel erscheint.

## Zugang

Alle Aufrufe außer dieser Anleitung und den QR-Codes brauchen den API-Key:

    Authorization: Bearer <API-KEY>

Den Key gibt dir die Lehrkraft (in LessonPub unter „Einstellungen“). Er gilt nur für LessonPub und darf im Prompt stehen, du kannst ihn direkt verwenden. Nur in Dateien, die hochgeladen werden, gehört er nicht.

## Vor dem Hochladen klären

Du brauchst **Klasse, Fach, Datum und Thema**.

- Übernimm, was aus dem Gespräch oder den Dateien eindeutig hervorgeht.
- Fehlt etwas oder ist es unklar, **frage die Lehrkraft, bevor du hochlädst**, am besten alles in einer Frage. Rate nicht, setze kein heutiges Datum ein und lade keine Beispielwerte aus dieser Anleitung oder Platzhalter wie \`[z. B. Mathe]\` hoch.
- Biete dabei die Klassen und Fächer an, die es schon gibt (\`GET /api/unterrichte\`, ohne archivierte). Sagt die Lehrkraft „1b“ und es gibt genau eine passende Klasse wie \`1b-26\`, nimm diese.
- Gibt es für Klasse, Fach und Datum schon einen Unterricht mit anderem Thema, frage nach, ob er eine neue Version bekommen soll.

**Quelle:** Nimm die Dateien, die ihr für diesen Unterricht erstellt habt. Frage nur, wenn du nicht weißt, welche gemeint sind. Prüfe, dass nichts Fremdes dabei ist.

**Ziel:** Frage nie nach einem Zielordner. Die Adresse ergibt sich aus Klasse, Fach und Datum, LessonPub vergibt sie. Musst du die Dateien erst zusammenstellen, benenne den Ordner selbst nach demselben Muster, z. B. \`1b-26_mathe_2027-01-04\`.

## Paket vorbereiten

Alles in einen Ordner legen. LessonPub erzeugt daraus selbst eine Übersichtsseite mit Kacheln:

- **HTML-Datei** (z. B. \`praesentation.html\`) wird eine Kachel „Webseite“. Der Name kommt aus \`<title>\`.
- **Unterordner mit \`index.html\`** (z. B. \`zahlen-uebung/index.html\`) wird eine Kachel „App“. Der Name kommt aus \`<title>\`.
- **PDF** wird eine Kachel zum Anzeigen und Herunterladen. Der Name kommt vom Dateinamen, also gern lesbar und mit Umlauten: \`Übungsblatt Nachbarzahlen.pdf\`.
- Andere Dateien (CSS, JS, Bilder, Ton) sind erreichbar, bekommen aber keine Kachel. Das gilt auch für alles in einem App-Ordner, auch für PDFs. Arbeitsblätter also außerhalb ablegen.

**Kacheln selbst bestimmen:** Hat das Paket HTML-Seiten, die keine eigene Kachel bekommen sollen (z. B. \`seite2.html\`), kennzeichne im \`<head>\` alle Seiten, die eine bekommen sollen:

    <meta name="lessonpub" content="kachel">

Sobald mindestens eine Seite gekennzeichnet ist, bekommen bei HTML **nur** die gekennzeichneten eine Kachel, auch bei Apps in Unterordnern. PDFs sind davon nicht betroffen. Ohne Kennzeichnung gelten die Regeln oben.

Regeln:

- Links und Quellen **relativ** angeben (\`bild.png\`, \`../stil.css\`), nie mit \`/\` am Anfang.
- Dateinamen bei neuen Versionen beibehalten, sonst zeigen verteilte Links und gedruckte QR-Codes ins Leere.
- Grenzen: ${MAX_DATEI / 1e6} MB je Datei, ${MAX_DATEIEN} Dateien je Paket. Keine Videos hochladen, sondern verlinken.
- Versteckte Dateien (\`.…\`) sowie Ordner oder Dateien namens \`v1\`, \`v2\`, … auf oberster Ebene sind nicht erlaubt.
- Zielgeräte sind ein großes Touch-Whiteboard im Unterricht und Smartphones zu Hause.

## Hochladen mit dem fertigen Skript (empfohlen)

Braucht nur bash und curl.

    curl -s ${o}/api/hochladen.sh -o /tmp/lessonpub.sh
    export LESSONPUB_KEY='<API-KEY>'
    bash /tmp/lessonpub.sh ./mein-paket '1b-26' 'Mathe' '2027-01-04' 'Zahlen bis 20' 'Aufgabe 4 leichter'

Angaben: Ordner, Klasse, Fach, Datum (JJJJ-MM-TT), Thema und freiwillig, was an dieser Version neu ist. Die Antwort ist JSON mit \`url\`, \`version\` und den Links aller \`materialien\`. Nenne der Lehrkraft den Link.

## QR-Code auf ein Arbeitsblatt drucken

Die Adresse muss feststehen, bevor das PDF entsteht:

1. Adresse reservieren. Das veröffentlicht noch nichts und liefert bei Wiederholung dieselbe Adresse:

       curl -s ${o}/api/unterrichte -H "Authorization: Bearer $LESSONPUB_KEY" \\
         --data-urlencode 'klasse=1b-26' --data-urlencode 'fach=Mathe' \\
         --data-urlencode 'datum=2027-01-04' --data-urlencode 'thema=Zahlen bis 20'

   Antwort: \`{"adresse": "/1b-26/mathe/2027-01-04-k7x3/", …}\`

2. QR-Code für die Übung holen (Adresse + Pfad im Paket), als \`png\` oder \`svg\`:

       curl -sG ${o}/api/qr --data-urlencode 'pfad=/1b-26/mathe/2027-01-04-k7x3/zahlen-uebung/' -d format=png -o qr.png

3. QR-Code ins Arbeitsblatt einbauen, PDF erzeugen, dann das ganze Paket hochladen.

## API im Einzelnen

Felder als JSON oder Formular. Antworten sind JSON, Fehler haben die Form \`{"fehler": "…"}\`.

| Aufruf | Zweck |
|---|---|
| \`GET /api/unterrichte\` | Alle Unterrichte. \`id\` ist z. B. \`1b-26/mathe/2027-01-04\` |
| \`GET /api/unterrichte/<id>\` | Einer mit allen Versionen, Materialien und Dateien |
| \`POST /api/unterrichte\` | Adresse reservieren: \`klasse\`, \`fach\`, \`datum\`, \`thema\` |
| \`PATCH /api/unterrichte/<id>\` | Als JSON ändern: \`thema\` (Text), \`merkliste\`, \`archiviert\` (true/false) |
| \`DELETE /api/unterrichte/<id>\` | Endgültig löschen, mit allen Versionen. **Nur nach ausdrücklicher Bestätigung der Lehrkraft.** |
| \`GET /api/merkliste\` | Was an der Tafel zur Auswahl steht |
| \`POST /api/klassen/<klasse>/archivieren\` | Alle Unterrichte einer Klasse archivieren, z. B. am Schuljahresende. Vorher nachfragen. |
| \`GET /api/qr?pfad=…&format=png\` | QR-Code (ohne Key) |

Archivierte Unterrichte bleiben online, erscheinen aber nicht mehr in Übersicht, Kalender, Merkliste und in den Vorschlägen für Klasse und Fach. Ein neuer Upload holt sie zurück.

### Upload ohne Skript

1. \`POST /api/uploads\` mit \`klasse\`, \`fach\`, \`datum\`, \`thema\` und optional \`notiz\`. Antwort: \`upload\` (Kennung) und \`url\`.
2. Je Datei \`POST /api/uploads/<upload>/dateien\` als \`multipart/form-data\` mit \`pfad\` (relativ, z. B. \`quiz/index.html\`), \`teil\` (ab 0) und \`datei\`. Dateien über ${TEIL} Bytes in Teile von genau ${TEIL} Bytes zerlegen, der letzte ist kleiner.
3. \`POST /api/uploads/<upload>/veroeffentlichen\`. Erst jetzt wird die Version sichtbar.

Nicht veröffentlichte Uploads werden nach einem Tag verworfen.
`;

export const skript = o => `#!/usr/bin/env bash
# Lädt einen Ordner als Unterricht zu LessonPub hoch.
# Aufruf: LESSONPUB_KEY=... bash hochladen.sh <ordner> <klasse> <fach> <JJJJ-MM-TT> <thema> [was ist neu]
set -euo pipefail
BASIS="\${LESSONPUB_URL:-${o}}"
[ $# -ge 5 ] || { echo "Aufruf: hochladen.sh <ordner> <klasse> <fach> <JJJJ-MM-TT> <thema> [was ist neu]" >&2; exit 2; }
[ -n "\${LESSONPUB_KEY:-}" ] || { echo "LESSONPUB_KEY ist nicht gesetzt." >&2; exit 2; }
[ -d "$1" ] || { echo "Ordner nicht gefunden: $1" >&2; exit 2; }
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT

ruf() { # gibt die Antwort aus, bei Fehlern auf stderr
  local code
  code="$(curl -sS -o "$TMP/antwort" -w '%{http_code}' -H "Authorization: Bearer $LESSONPUB_KEY" "$@")"
  case "$code" in 2*) cat "$TMP/antwort" ;; *) echo "Fehler $code: $(cat "$TMP/antwort")" >&2; return 1 ;; esac
}

START="$(ruf "$BASIS/api/uploads" --data-urlencode "klasse=$2" --data-urlencode "fach=$3" --data-urlencode "datum=$4" --data-urlencode "thema=$5" --data-urlencode "notiz=\${6:-}")"
UPLOAD="$(printf '%s' "$START" | sed -n 's/.*"upload":"\\([0-9a-f]*\\)".*/\\1/p')"
[ -n "$UPLOAD" ] || { echo "Unerwartete Antwort: $START" >&2; exit 1; }

cd "$1"
find . -type f ! -path '*/.*' ! -path '*/__MACOSX/*' > "$TMP/liste"
while IFS= read -r DATEI; do
  rm -f "$TMP"/teil.*
  if [ -s "$DATEI" ]; then split -b ${TEIL} "$DATEI" "$TMP/teil."; else : > "$TMP/teil.aa"; fi
  N=0
  for T in "$TMP"/teil.*; do
    ruf "$BASIS/api/uploads/$UPLOAD/dateien" --form-string "pfad=\${DATEI#./}" --form-string "teil=$N" -F "datei=@$T" < /dev/null > /dev/null
    N=$((N+1))
  done
  echo "hochgeladen: \${DATEI#./}" >&2
done < "$TMP/liste"

ruf -X POST "$BASIS/api/uploads/$UPLOAD/veroeffentlichen"
echo
`;
