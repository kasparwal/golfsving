# Golfsving

Lokal nettside som analyserer en video av golfsvingen din.

**På telefon:** åpne https://kasparwal.github.io/golfsving/ og legg siden til på hjemskjermen.

**På Mac uten nett-versjonen:** dobbeltklikk `Start golfsving.command`. Lukk terminalvinduet for å stoppe.

Videoen behandles i nettleseren og sendes ikke ut av enheten. Chatten sender det du skriver, og bildene og svingen du legger ved, til Anthropic. Biblioteket (MediaPipe 1.5.0) og kroppsmodellen
hentes fra jsDelivr og Google, så internett trengs første gang.

- `analysis.js` – finner svingfasene, måler og velger råd (grensene ligger i `RULES`)
- `app.js` – video, kroppsgjenkjenning og visning
- `history.js` / `history-view.js` – lagrede svinger (IndexedDB på enheten), sammenligning, graf, eksport og import
- `goal.js` – treningsmål: om en endring er større enn vanlig variasjon (90 %-grenser)
- `technique.js` / `technique-view.js` – teknikkhjelp for grep, oppstilling, chipping, putting og bunker
- `chat.js` / `chat-view.js` – chat med Claude (`@anthropic-ai/sdk` 1.25.0 fra jsDelivr). Bruker din egen API-nøkkel,
  som bare ligger i nettleseren på enheten. Legg aldri en nøkkel i koden, siden repoet er offentlig.
- `tabs.js` – fanene
- `test/run.js` – tester med kunstige svinger:
  `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m test/run.js`
