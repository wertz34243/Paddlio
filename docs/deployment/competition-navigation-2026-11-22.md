# Wettkampf-Navigation im iPhone-Hochformat

Basis: 37081c7f. Stand 22.11.2026.

Die Wettkampf-Reiter werden bis 600px mehrzeilig mit mindestens 44px hohen
Bedienflächen dargestellt. Alle Reiter sind ohne horizontale Wischgeste
erreichbar und bleiben vom generischen Scroll-Hide-Zustand unabhängig.
Die Bestzeitenübersicht erhält zwei Spalten; Mannschaft und Bestzeit werden
nicht mitten im Wort getrennt. Breitere Ansichten behalten ihre Navigation.

Produktänderungen beschränken sich auf zwei CSS-Klassen in App/Bestzeitenansicht
und entsprechend eingegrenzte CSS-Regeln.
Lokale Komponentenfixture verwendet echte Navigation, Bestzeitenansicht,
Produkt-CSS und den echten Scroll-Hook. Externe Netzwerkzugriffe sind blockiert.

Geprüft: 14 Edge-/Mobile-Edge-Tests bei 320,393,402,440,874,1024px, Scrollen,
Ausrichtungswechsel und Wortumbrüche. TypeScript, 244 Unit-Tests und Build
bestanden; bekannte Vite-Chunkwarnung bleibt. 402px-Ansicht visuell kontrolliert.

Safari/WebKit ist lokal nicht installiert. Der echte Safari-Nachtest bleibt nach
geschützter DEV-Bereitstellung erforderlich. Kein Datenmodell-, Auth- oder
Berechtigungswechsel. Deployment und Geräteergebnisse werden in HANDOFF und
Release-Bericht fortgeschrieben.
