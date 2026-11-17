import { afterEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock("../lib/supabase", () => ({ getSupabaseClient: () => mocks }));
import { listRegistrationClubs } from "./registrationClubService";
afterEach(() => vi.resetAllMocks());
describe("public registration club contract", () => {
  it("uses only the narrow RPC and discards additional private fields", async () => {
    mocks.rpc.mockResolvedValue({ data: [{ id: "id", name: "Club", contact_email: "private" }], error: null });
    expect(await listRegistrationClubs()).toEqual([{ clubId: "id", name: "Club", status: "active" }]);
    expect(mocks.rpc).toHaveBeenCalledWith("list_registration_clubs");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("accepts an empty result without stale fallback", async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    expect(await listRegistrationClubs()).toEqual([]);
  });
  it("fails closed on permission errors without a table fallback", async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { code: "42501" } });
    await expect(listRegistrationClubs()).rejects.toEqual({ code: "42501" });
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("rejects malformed responses", async () => {
    mocks.rpc.mockResolvedValue({ data: [{ id: 3 }], error: null });
    await expect(listRegistrationClubs()).rejects.toThrow("Ungültige Vereinsliste");
  });
});
