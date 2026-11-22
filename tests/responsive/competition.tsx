import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { SegmentNav } from "../../src/components/SegmentNav";
import { CompetitionBestTimesView } from "../../src/views/CompetitionBestTimesView";
import "../../src/styles.css";
import { useAppChromeVisibility } from "../../src/hooks/useAutoHideOnScroll";

// Local component harness: no AuthProvider, credentials or backend initialization.
function Fixture() {
  const [active, setActive] = useState("Bestzeiten");
  const { topChromeVisible } = useAppChromeVisibility();
  const labels = ["Meine Wettkämpfe", "Ergebnisse", "Bestzeiten", "Saisonstatistik", "Ergebnisanalyse", "Import", "Videos", "Coach-Ansicht"];
  return <div className={`app-shell app-shell-phone ${topChromeVisible ? "scroll-chrome-visible" : "scroll-chrome-hidden"}`} style={{ display: "block", padding: 16, minHeight: "200vh" }}>
    <div className="category-shell competition-category-shell">
      <SegmentNav label="Wettkampf Kategorien" items={labels.map(label => ({ id: label, label }))} activeId={active} onChange={setActive} />
      <CompetitionBestTimesView competitions={[]} />
    </div>
  </div>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
