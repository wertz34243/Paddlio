import { describe, expect, it, vi, afterEach } from "vitest";
import { downloadExport, exportColumns, rowsToCsv } from "./exportBuilder";
import { seedData } from "../../data/seed";
import type { User } from "../../domain/types";

afterEach(() => vi.unstubAllGlobals());
describe("export file contracts", () => {
  it.each(Object.entries(exportColumns))("keeps headers for empty %s CSV", (_, columns) => {
    expect(rowsToCsv([], columns)).toBe("\uFEFF" + columns.join(";"));
  });
  it("keeps order, missing cells, escaping and formula protection", () => {
    expect(rowsToCsv([{ Titel: '=1+1', Datum: '2026-11-11', Notiz: 'a;"b' }], ["Datum", "Titel", "Dauer", "Notiz"]))
      .toBe('\uFEFFDatum;Titel;Dauer;Notiz\r\n2026-11-11;\'=1+1;;"a;""b"');
  });
  it.each(["csv", "xlsx"] as const)("downloads an empty training %s with headers and no phantom row", async (format) => {
    let blob: Blob | undefined;
    const anchor = { href: "", download: "", click: vi.fn(), remove: vi.fn() };
    vi.stubGlobal("document", { createElement: () => anchor, body: { appendChild: vi.fn() } });
    vi.stubGlobal("URL", { createObjectURL: (value: Blob) => { blob = value; return "blob:test"; }, revokeObjectURL: vi.fn() });
    const count = await downloadExport("training_plans", format, { ...seedData, plan: [] }, {} as User);
    expect(count).toBe(0);
    expect(anchor.click).toHaveBeenCalledOnce();
    if (format === "csv") expect(await blob!.text()).toBe(exportColumns.training_plans.join(";"));
    else {
      const XLSX = await import("@e965/xlsx");
      const workbook = XLSX.read(await blob!.arrayBuffer(), { type: "array" });
      expect(XLSX.utils.sheet_to_json(workbook.Sheets[workbook.SheetNames[0]], { header: 1 })).toEqual([exportColumns.training_plans]);
    }
  });
});
