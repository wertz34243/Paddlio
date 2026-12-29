import { describe, expect, it } from "vitest";
import { canReadClubDocument } from "./clubDocumentScope";
import type { ClubDocument } from "./types";

const doc: ClubDocument = {id:"doc",clubId:"club-a",folder:"Formulare",title:"Test",fileName:"",fileUrl:"",mimeType:"",visibleForRoles:["coach","teamAdmin"],ownerUserId:"owner",uploadedByUserId:"creator",visibility:"club",createdAt:"",updatedAt:""};
describe("conservative club document display",()=>{
  it("does not grant legacy selected coach or team admin access",()=>{
    expect(canReadClubDocument(doc,"other","coach","club-a")).toBe(false);
    expect(canReadClubDocument(doc,"other","teamAdmin","club-a")).toBe(false);
  });
  it("allows owner/creator, canonical club admin, global admin only",()=>{
    expect(canReadClubDocument(doc,"owner","athlete","club-b")).toBe(true);
    expect(canReadClubDocument(doc,"creator","coach","")).toBe(true);
    expect(canReadClubDocument(doc,"other","clubAdmin","club-a")).toBe(true);
    expect(canReadClubDocument(doc,"other","clubAdmin","club-b")).toBe(false);
    expect(canReadClubDocument(doc,"other","admin","")).toBe(true);
  });
  it("does not assume cached unknown or private visibility",()=>{
    expect(canReadClubDocument({...doc,visibility:undefined},"other","clubAdmin","club-a")).toBe(false);
    expect(canReadClubDocument({...doc,visibility:"private"},"other","admin","club-a")).toBe(false);
  });
});