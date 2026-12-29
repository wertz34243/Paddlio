import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../lib/supabase", () => ({ getSupabaseClient: () => mocks }));
import { joinErrorMessage, listJoinRequests, reviewJoinRequest } from "./clubJoinService";
afterEach(() => vi.resetAllMocks());
describe("club join contract", () => {
  it("does not fall back to direct table writes on errors", async () => {
    mocks.rpc.mockResolvedValue({ error: { message: "club_join_forbidden" } });
    await expect(reviewJoinRequest("request", "approved")).rejects.toMatchObject({ message: "club_join_forbidden" });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("requires an acknowledged decision", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: null });
    await expect(reviewJoinRequest("request", "approved")).rejects.toThrow("Unconfirmed");
    mocks.rpc.mockResolvedValue({ data: "approved", error: null });
    await expect(reviewJoinRequest("request", "approved")).resolves.toBeUndefined();
  });
  it("rejects malformed and failed status responses instead of claiming success", async () => {
    mocks.rpc.mockResolvedValue({ data: [{ status: "approved" }], error: null });
    await expect(listJoinRequests()).rejects.toThrow();
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    await expect(listJoinRequests()).rejects.toMatchObject({ code: "PGRST202" });
  });
  it("accepts the minimal request contract", async () => {
    const row = { id: "request", user_id: "user", club_id: "club", club_name: "Club", applicant_name: null, status: "pending", can_review: false };
    mocks.rpc.mockResolvedValue({ data: [row], error: null });
    expect(await listJoinRequests()).toEqual([row]);
  });
  it.each(["club_join_forbidden", "club_join_existing_assignment", "club_join_already_decided", "club_join_invalid_club", "club_join_email_unconfirmed"])("explains %s without disclosing raw server details", (message) => {
    const text = joinErrorMessage({ message });
    expect(text).not.toContain(message);
    expect(text.length).toBeGreaterThan(20);
  });
});
