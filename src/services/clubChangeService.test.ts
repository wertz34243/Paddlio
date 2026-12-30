import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../lib/supabase", () => ({ getSupabaseClient: () => mocks }));
import { listClubChanges, requestClubChange, reviewClubChange, withdrawClubChange, switchAthleteClub, listOwnAthleteClubIds } from "./clubChangeService";
const ok = (data: unknown) => ({ data, error: null });
beforeEach(() => vi.resetAllMocks());
describe("club change client boundaries", () => {
  it.each([true, false])("sends explicit keep-old=%s without actor or role", async keep => {
    mocks.rpc.mockResolvedValue(ok("request-id"));
    expect(await requestClubChange("target", keep)).toBe("request-id");
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("paddlio_request_club_change_501", { p_target: "target", p_keep_old: keep });
  });
  it("rejects malformed or unconfirmed requests", async () => {
    mocks.rpc.mockResolvedValue(ok(null));
    await expect(requestClubChange("target", true)).rejects.toThrow("Unconfirmed");
    mocks.rpc.mockResolvedValue(ok([{ status: "unknown" }]));
    await expect(listClubChanges()).rejects.toThrow("Invalid");
  });
  it("checks review, withdrawal and active context responses", async () => {
    mocks.rpc.mockResolvedValueOnce(ok("approved")).mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok("target")).mockResolvedValueOnce(ok("wrong"));
    await reviewClubChange("request-id", "approved");
    await withdrawClubChange("request-id");
    await switchAthleteClub("target");
    await expect(switchAthleteClub("target")).rejects.toThrow("Unconfirmed");
  });
  it("limits queried memberships to own athlete and active", async () => {
    const b = { select: vi.fn(), eq: vi.fn() };
    b.select.mockReturnValue(b); b.eq.mockReturnValueOnce(b).mockReturnValueOnce(b).mockResolvedValueOnce(ok([{club_id:"target"}]));
    mocks.from.mockReturnValue(b);
    expect(await listOwnAthleteClubIds("me")).toEqual(["target"]);
    expect(b.eq.mock.calls).toEqual([["user_id","me"],["role","Athlete"],["status","active"]]);
  });
});