import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { listCloudClubs, type CloudClub } from "../services/clubService";
import { clubChangeError, listClubChanges, listOwnAthleteClubIds, requestClubChange, reviewClubChange, switchAthleteClub, withdrawClubChange, type ClubChange } from "../services/clubChangeService";
import "./ClubChangePanel.css";

const statusNames = { pending: "Freigabe ausstehend", approved: "Angenommen", rejected: "Abgelehnt", withdrawn: "Zurückgezogen" } as const;

export function ClubChangePanel({management=false}:{management?:boolean}) {
  const {currentUser,profile,cloudStatus,pendingSyncCount,failedSyncCount,refreshCloudData}=useAuth();
  const userId=currentUser?.id;
  const athlete=Boolean(profile&&profile.id===userId&&profile.status==="active"&&profile.roles.length>0&&profile.roles.every(r=>r==="Athlete"));
  const [rows,setRows]=useState<ClubChange[]>([]);
  const [clubs,setClubs]=useState<CloudClub[]>([]);
  const [memberships,setMemberships]=useState<string[]>([]);
  const [target,setTarget]=useState("");
  const [activeTarget,setActiveTarget]=useState("");
  const [keep,setKeep]=useState<""|"keep"|"leave">("");
  const [filter,setFilter]=useState("");
  const [loading,setLoading]=useState(true);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [revision,setRevision]=useState(0);
  const currentClubId=profile?.club_id??"";
  const blocked=cloudStatus==="offline"||cloudStatus==="syncing"||cloudStatus==="error"||pendingSyncCount>0||failedSyncCount>0;
  useEffect(()=>{
    let cancelled=false;
    setLoading(true);setError("");setRows([]);setTarget("");setKeep("");
    if(!userId||(!management&&!athlete)){setLoading(false);return;}
    (async()=>{
      try{
        const result=await listClubChanges();
        const choices=management?[]:(await listCloudClubs()).filter(c=>c.status==="active");
        const own=management?[]:await listOwnAthleteClubIds(userId);
        if(!cancelled){setRows(result.filter(r=>management?r.can_review&&r.status==="pending":r.user_id===userId));setClubs(choices);setMemberships(own);}
      }catch(e){if(!cancelled)setError(clubChangeError(e));}
      finally{if(!cancelled)setLoading(false);}
    })();
    return()=>{cancelled=true;};
  },[userId,athlete,management,revision]);
  useEffect(()=>{setActiveTarget(currentClubId);},[currentClubId,userId]);
  if(!userId||(!management&&!athlete))return null;
  const open=rows.some(r=>r.status==="pending");
  const targetClubs=clubs.filter(c=>c.id!==currentClubId&&!memberships.includes(c.id)&&(c.id===target||([c.name,c.city].join(" ")).toLowerCase().includes(filter.toLowerCase().trim())));
  async function run(action:()=>Promise<unknown>,success:string,refresh=false){
    if(busy||blocked)return;
    setBusy(true);setError("");setMessage("");
    try{await action();setMessage(success);setRevision(r=>r+1);if(refresh)await refreshCloudData();}
    catch(e){setError(clubChangeError(e));}
    finally{setBusy(false);}
  }
  return <section className="section-block club-change-panel" aria-label={management?"Vereinswechselanfragen verwalten":"Vereine wechseln"}>
    <h3>{management?"Vereinswechselanfragen":"Vereine und Vereinswechsel"}</h3>
    {loading&&<p role="status">Vereinswechsel werden geladen.</p>}
    {error&&<p role="alert" className="error-text">{error}</p>}
    {message&&<p role="status" className="card-note">{message}</p>}
    {!management&&!loading&&!error&&<>
      {memberships.length>1&&<div className="club-change-card">
        <h4>Aktiven Verein wählen</h4>
        <p>Du kannst zwischen deinen bestätigten Mitgliedschaften wechseln.</p>
        <label>Aktiver Verein<select value={activeTarget} onChange={e=>setActiveTarget(e.target.value)} disabled={busy||blocked}>
          {clubs.filter(c=>memberships.includes(c.id)).map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
        </select></label>
        <button type="button" className="secondary-button" disabled={busy||blocked||!activeTarget||activeTarget===currentClubId}
          onClick={()=>void run(()=>switchAthleteClub(activeTarget),"Aktiver Verein wurde bestätigt.",true)}>Aktiven Verein wechseln</button>
      </div>}
      {!open&&<div className="club-change-card">
        <h4>Weiteren oder neuen Verein beantragen</h4>
        <p>Erst nach Freigabe durch den neuen Verein wird deine Zuordnung geändert.</p>
        <label>Verein suchen<input type="search" value={filter} onChange={e=>setFilter(e.target.value)} placeholder="Name oder Ort" disabled={busy||blocked}/></label>
        <label>Neuer Verein<select value={target} onChange={e=>setTarget(e.target.value)} disabled={busy||blocked}>
          <option value="">Verein auswählen</option>
          {targetClubs.map(c=><option key={c.id} value={c.id}>{c.name}{c.city?" · "+c.city:""}</option>)}
        </select></label>
        {currentClubId&&<label>Was soll mit deinem bisherigen Verein passieren?<select value={keep} onChange={e=>setKeep(e.target.value as typeof keep)} disabled={busy||blocked}>
          <option value="">Bitte entscheiden</option><option value="keep">Behalten – beide Mitgliedschaften bleiben aktiv</option><option value="leave">Verlassen – alte Zuordnung wird nach Annahme inaktiv</option>
        </select></label>}
        <button type="button" className="primary-button" disabled={busy||blocked||!target||Boolean(currentClubId&&!keep)}
          onClick={()=>{const name=clubs.find(c=>c.id===target)?.name??"";if(window.confirm("Vereinsanfrage an "+name+" senden? "+(keep==="leave"?"Der bisherige Verein wird erst nach Annahme verlassen.":"Bisherige Mitgliedschaften bleiben erhalten.")))void run(()=>requestClubChange(target,!currentClubId||keep==="keep"),"Anfrage gespeichert. Freigabe steht aus.");}}>Vereinsanfrage senden</button>
      </div>}
    </>}
    {rows.map(r=><article className="club-change-card" key={r.id}>
      <strong>{r.source_club_name?r.source_club_name+" → ":""}{r.target_club_name}</strong>
      {management&&<p>{r.applicant_name||"Sportler"}</p>}
      <p>{r.keep_old_membership?"Bisherigen Verein behalten":"Bisherigen Verein nach Annahme verlassen"} · {statusNames[r.status]}</p>
      {r.status==="pending"&&(management&&r.can_review?<div className="club-change-actions">
        <button type="button" className="primary-button" disabled={busy||blocked} onClick={()=>{if(window.confirm("Vereinswechsel mit der gewählten Mitgliedschaftsoption annehmen?"))void run(()=>reviewClubChange(r.id,"approved"),"Vereinswechsel bestätigt.",true);}}>Annehmen</button>
        <button type="button" className="secondary-button" disabled={busy||blocked} onClick={()=>void run(()=>reviewClubChange(r.id,"rejected"),"Anfrage abgelehnt.")}>Ablehnen</button>
      </div>:!management?<button type="button" className="secondary-button" disabled={busy||blocked} onClick={()=>void run(()=>withdrawClubChange(r.id),"Anfrage zurückgezogen.")}>Anfrage zurückziehen</button>:null)}
    </article>)}
    {management&&!loading&&!error&&rows.length===0&&<p>Keine offenen Vereinswechselanfragen.</p>}
    {blocked&&<p className="card-note">Bitte zuerst die laufenden Synchronisierungen abschließen.</p>}
    <button type="button" className="secondary-button" disabled={busy||loading} onClick={()=>setRevision(r=>r+1)}>Status aktualisieren</button>
  </section>;
}
