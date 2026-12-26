# Black Jack – Spielen & Trainieren

**App:** https://jens8817.github.io/blackjack-trainer/

- **Spielen** (`spiel.html`): Guthaben, bis zu 3 Boxen, CSM mit 1–8 Decks, Versicherung/Even Money, Mehrfachteilen, Aufgeben. Alle Regeln einstellbar, Vorlagen für Bayern, Europa und die USA, eigene Vorlagen speicherbar. Trainer im Spiel: Feedback, Tipp-Knopf, Lernmodus, Warnung bei Abweichung. Sitzungsstatistik mit Guthabenkurve und Fehlerliste mit Kosten.
- **Trainieren** (`trainer.html`): Basisstrategie üben, Fehler wiederholen, „Alle Varianten durchspielen“, Fehler-Matrix, EU- und Bayern-Regeln.

Die Strategie im Spiel wird für jede Regelkombination berechnet (`js/strategie.js`): Basisstrategie-Tabelle, Erwartungswerte jedes Zuges und Bankvorteil. Geprüft gegen Simulationen mit je 4 Millionen Runden.

Läuft offline und lässt sich als App installieren:
- **iPhone:** In Safari öffnen → Teilen → „Zum Home-Bildschirm“
- **Android:** In Chrome öffnen → Menü → „App installieren“ / „Zum Startbildschirm hinzufügen“
- **Ubuntu:** In Chrome/Chromium öffnen → Installieren-Symbol in der Adressleiste

Der Fortschritt wird pro Gerät im Browser gespeichert.
