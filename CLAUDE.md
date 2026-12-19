# WATTZEN – Hinweise für die Zusammenarbeit

## Rückfragen
- Offene Fragen, Verständnisthemen und Entscheidungen, die der Nutzer treffen soll, **immer als Pop-up** stellen
  (Frage-Dialog mit Auswahlmöglichkeiten), nicht als Fließtext im Chat. Ausdrücklicher, dauerhafter Wunsch des Nutzers.
- Die empfohlene Option zuerst nennen und so kennzeichnen.

## Sprache und Stil
- Oberfläche, Commit-Nachrichten und Antworten auf Deutsch; Zahlen im deutschen Format (1.234,56).
- Design: Mattschwarz #141414, Graphit #2B2D31, Rennsport-Gelb #FFD21A als einziger Akzent;
  Anton für große Zahlen und Überschriften, Inter für Text.

## Technik
- Vite + React + TypeScript, Daten in IndexedDB (Dexie). Schema-Änderungen immer mit Migration (Version hochzählen).
- Rechenlogik in reinen Funktionen unter `src/calc/` mit Vitest-Tests.
- Vor dem Push: `npx tsc --noEmit`, `npm test`, `npm run build`. Deploy über GitHub Pages bei Push auf `main`.
