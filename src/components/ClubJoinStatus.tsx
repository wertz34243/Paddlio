import { joinStatusLabel, type JoinRequest } from "../services/clubJoinService";
import "./clubJoinPanel.css";

export function ClubJoinStatus({ rows, management, loading, busy, error, requestedClub, onDecide, onRefresh }: {
  rows: JoinRequest[]; management: boolean; loading: boolean; busy: boolean; error: string; requestedClub: boolean;
  onDecide: (row: JoinRequest, decision: "approved" | "rejected") => void; onRefresh: () => void;
}) {
  return <section className="section-block club-join-panel" aria-label={management ? "Beitrittsanfragen verwalten" : "Mein Vereinsbeitritt"}>
    <h3>{management ? "Offene Beitrittsanfragen" : "Vereinsbeitritt"}</h3>
    {loading && <p role="status">Beitrittsstatus wird geladen …</p>}
    {error && <p role="alert">{error}</p>}
    {!loading && !error && rows.length === 0 && <p>{management ? "Keine offenen Anfragen." : requestedClub
      ? "Für deine Vereinsauswahl ist keine Beitrittsanfrage nachgewiesen. Bitte wende dich an die Vereinsverwaltung. Es wurden keine Vereinsrechte vergeben."
      : "Keine Beitrittsanfrage vorhanden."}</p>}
    {rows.map((row) => <article key={row.id} className="club-join-entry">
      <strong>{row.club_name}</strong>
      {management && <span>{row.applicant_name || "Neues Mitglied"}</span>}
      <p role="status">{joinStatusLabel[row.status]}</p>
      {row.status === "rejected" && <p>Dein Konto bleibt bestehen. Dieser Beitritt gewährt keine Vereinsrechte.</p>}
      {management && row.can_review && row.status === "pending" && <div className="club-join-actions">
        <button type="button" disabled={busy || loading} onClick={() => onDecide(row, "approved")}>Beitritt annehmen</button>
        <button type="button" disabled={busy || loading} onClick={() => onDecide(row, "rejected")}>Beitritt ablehnen</button>
      </div>}
    </article>)}
    <button type="button" disabled={busy || loading} onClick={onRefresh}>Status aktualisieren</button>
  </section>;
}
