import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { joinErrorMessage, listJoinRequests, reviewJoinRequest, type JoinRequest } from "../services/clubJoinService";
import { ClubJoinStatus } from "./ClubJoinStatus";

export function ClubJoinPanel({ management = false }: { management?: boolean }) {
  const { currentUser, refreshCloudData } = useAuth();
  const [rows, setRows] = useState<JoinRequest[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const userId = currentUser?.id;
  useEffect(() => {
    let cancelled = false;
    setRows([]); setError(""); setLoading(true);
    if (!userId) { setLoading(false); return; }
    void listJoinRequests().then((result) => { if (!cancelled) setRows(result); })
      .catch((e: unknown) => { if (!cancelled) setError(joinErrorMessage(e)); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [userId, revision]);
  if (!userId) return null;
  const visible = rows.filter((r) => management ? r.can_review && r.status === "pending" : r.user_id === userId);
  const requestedClub = Boolean(currentUser?.user_metadata?.clubId);
  async function decide(row: JoinRequest, decision: "approved" | "rejected") {
    if (busy) return;
    setBusy(true); setError("");
    try { await reviewJoinRequest(row.id, decision); setRevision((r) => r + 1); }
    catch (e) { setError(joinErrorMessage(e)); }
    finally { setBusy(false); }
  }
  return <ClubJoinStatus rows={visible} management={management} loading={loading} busy={busy} error={error}
    requestedClub={requestedClub} onDecide={(row, decision) => void decide(row, decision)}
    onRefresh={() => { setRevision((r) => r + 1); void refreshCloudData(); }} />;
}
