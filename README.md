# LessonPub

Veröffentlicht Unterrichtsvorbereitungen (HTML, kleine Apps, PDFs) je Klasse, Fach und Datum, mit Versionen, Merkliste für die Tafel und API für Claude Code.

- **Anleitung für Claude und API-Doku:** `/api/anleitung` auf der laufenden Seite, Quelle `netlify/lib/anleitung.mjs`
- **Frontend:** `public/`, ohne Build-Schritt, nutzt nur die API
- **Backend:** `netlify/functions/`, Logik in `netlify/lib/`
- **Daten:** Netlify Blobs, Stores `daten` (JSON) und `dateien`. Aufbau siehe `netlify/lib/speicher.mjs`

## Lokal

    npm install
    cp .env.example .env      # PINs eintragen
    npx netlify-cli dev --offline
    npm test

## Deployen

    npx netlify-cli deploy --prod

In einem neuen Netlify-Konto vorher `npx netlify-cli login`, `npx netlify-cli sites:create --name <name>` und die Variablen `ADMIN_PIN` und `UNTERRICHT_PIN` setzen (`npx netlify-cli env:set`). Der Bestand liegt in Netlify Blobs und zieht nicht automatisch mit um.

Die Plakette „Powered by Netlify“ ist in neuen Projekten im Free-Tarif an. Ausschalten in den Projekteinstellungen oder mit:

    npx netlify-cli api updateSite --data '{"site_id":"<id>","body":{"built_with_badge_enabled":false}}'

PIN vergessen: Variable auf einen neuen Wert setzen und neu deployen. Dann gilt wieder der Wert aus dem Environment.
