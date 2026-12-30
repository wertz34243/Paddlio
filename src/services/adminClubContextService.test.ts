import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), getUser: vi.fn(), stats: vi.fn() }));
vi.mock("../lib/supabase", () => ({ getSupabaseClient: () => ({ from: mocks.from, auth: { getUser: mocks.getUser } }) }));
vi.mock("./syncService", () => ({ getSyncQueueStats: mocks.stats }));
import { canSelectAdminClubContext, selectOwnAdminClubContext } from "./adminClubContextService";

const actor = "admin";
const original = { id: actor, roles: ["Admin", "Athlete"], status: "active", club_id: "old", active_club_id: "old" };
const confirmed = { ...original, club_id: "new", active_club_id: "new" };
const response = (data: unknown) => ({ data, error: null });

const builder = (data: unknown) => {
  const b = { select: vi.fn(), update: vi.fn(), eq: vi.fn(), is: vi.fn(), contains: vi.fn(), maybeSingle: vi.fn() };
  for (const method of [b.select, b.update, b.eq, b.is, b.contains]) method.mockReturnValue(b);
  b.maybeSingle.mockResolvedValue(response(data));
  return b;
};

const setup = (before: unknown = original, target: unknown = { id: "new", status: "active" }, after: unknown = confirmed) => {
  const pre = builder(before), club = builder(target), write = builder(after), post = builder(after);
  mocks.from.mockReturnValueOnce(pre).mockReturnValueOnce(club).mockReturnValueOnce(write).mockReturnValueOnce(post);
  return { pre, club, write, post };
};

beforeEach(() => {
  vi.resetAllMocks();
  mocks.stats.mockReturnValue({ total: 0 });
  mocks.getUser.mockResolvedValue({ data: { user: { id: actor } }, error: null });
});

describe("own admin context", () => {
  it("only exposes selection for the matching active global admin", () => {
    expect(canSelectAdminClubContext(actor, original)).toBe(true);
    expect(canSelectAdminClubContext("someone else", original)).toBe(false);
    expect(canSelectAdminClubContext(actor, { ...original, roles: ["Trainer"] })).toBe(false);
    expect(canSelectAdminClubContext(actor, { ...original, status: "inactive" })).toBe(false);
  });
  it("updates only the two profile context fields and confirms on server", async () => {
    const { write } = setup();
    expect(await selectOwnAdminClubContext(actor, "new")).toEqual(confirmed);
    expect(write.update).toHaveBeenCalledExactlyOnceWith({ club_id: "new", active_club_id: "new" });
    expect(write.eq).toHaveBeenCalledWith("id", actor);
    expect(write.eq).toHaveBeenCalledWith("club_id", "old");
    expect(write.contains).toHaveBeenCalledWith("roles", ["Admin"]);
    expect(mocks.from.mock.calls.map(([table]) => table)).toEqual(["profiles", "clubs", "profiles", "profiles"]);
  });
  it("blocks any pending synchronization without network writes", async () => {
    mocks.stats.mockReturnValue({ total: 1 });
    await expect(selectOwnAdminClubContext(actor, "new")).rejects.toThrow("Synchronisierungen");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("rejects account mismatch", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: { id: "other" } }, error: null });
    await expect(selectOwnAdminClubContext(actor, "new")).rejects.toThrow("anmelden");
    expect(mocks.from).not.toHaveBeenCalled();
  });
  it("rejects non-global admin even if UI claimed otherwise", async () => {
    const { write } = setup({ ...original, roles: ["Athlete"] });
    await expect(selectOwnAdminClubContext(actor, "new")).rejects.toThrow("globaler Admin");
    expect(write.update).not.toHaveBeenCalled();
  });
  it("rejects inactive or unknown clubs before write", async () => {
    const { write } = setup(original, { id: "new", status: "inactive" });
    await expect(selectOwnAdminClubContext(actor, "new")).rejects.toThrow("aktiver Verein");
    expect(write.update).not.toHaveBeenCalled();
  });
  it("rejects unconfirmed result", async () => {
    setup(original, { id: "new", status: "active" }, original);
    await expect(selectOwnAdminClubContext(actor, "new")).rejects.toThrow("nicht bestätigt");
  });
});