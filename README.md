# Golfsving

Lokal nettside som analyserer en video av golfsvingen din.

**På telefon:** åpne https://kasparwal.github.io/golfsving/ og legg siden til på hjemskjermen.

**På Mac uten nett-versjonen:** dobbeltklikk `Start golfsving.command`. Lukk terminalvinduet for å stoppe.

Videoen behandles i nettleseren og sendes ikke ut av enheten. Biblioteket (MediaPipe 1.5.0) og kroppsmodellen
hentes fra jsDelivr og Google, så internett trengs første gang.

- `analysis.js` – finner svingfasene, måler og velger råd (grensene ligger i `RULES`)
- `app.js` – video, kroppsgjenkjenning og visning
- `history.js` / `history-view.js` – lagrede svinger (IndexedDB på enheten), sammenligning, graf, eksport og import
- `goal.js` – treningsmål: om en endring er større enn vanlig variasjon (90 %-grenser)
- `technique.js` / `technique-view.js` – teknikkhjelp for grep, oppstilling, chipping, putting og bunker
- `sg.js` – strokes gained: tabeller fra Broadie (2012), PGA Tour (2010) og Broadie (2008), beregning, eksport og import
- `rounds-view.js` – fanen Runder
- `share.js` – deling og nedlasting av eksportfiler
- `tabs.js` – fanene
- `test/run.js` – tester med kunstige svinger:
  `/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc -m test/run.js`
