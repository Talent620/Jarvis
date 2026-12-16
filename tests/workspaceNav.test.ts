import { describe, expect, it } from "vitest";
import { allCenterIds } from "../src/lib/centerModel";
import { SCREENS } from "../src/lib/navIntent";
import {
  WORKSPACE_AREAS,
  allNavScreens,
  areaOfScreen,
  availableWorkspaceAreas,
  breadcrumbsFor,
  screenLabel,
} from "../src/lib/workspaceNav";

describe("JARVIS 7.0 — WorkspaceNav (14 obszarów bez luk i duplikatów)", () => {
  it("1. definiuje dokładnie 14 obszarów docelowych", () => {
    expect(WORKSPACE_AREAS.length).toBe(14);
  });

  it("2. brak duplikatów ekranów pomiędzy obszarami", () => {
    const rawAll = WORKSPACE_AREAS.flatMap((a) => a.screens);
    const unique = allNavScreens();
    expect(rawAll.length).toBe(unique.length);
  });

  it("3. każde ID z CENTER_GROUPS (allCenterIds) należy do dokładnie jednego obszaru", () => {
    const all = new Set(allNavScreens());
    const missing = allCenterIds().filter((id) => !all.has(id));
    expect(missing).toEqual([]);
  });

  it("4. każde ID z navIntent.SCREENS należy do dokładnie jednego obszaru", () => {
    const all = new Set(allNavScreens());
    const missing = SCREENS.map((s) => s.id).filter((id) => !all.has(id));
    expect(missing).toEqual([]);
  });

  it("5. wszystkie 14 docelowych obszarów WorkspaceNav ma available=true i podpięte ekrany", () => {
    expect(WORKSPACE_AREAS.find((a) => a.id === "agents")?.available).toBe(true);
    expect(WORKSPACE_AREAS.find((a) => a.id === "skills")?.screens).toEqual(["skillsManager"]);
    expect(WORKSPACE_AREAS.find((a) => a.id === "browser")?.screens).toEqual(["browserOperator"]);
    expect(WORKSPACE_AREAS.find((a) => a.id === "electronics")?.screens).toEqual(["electronicLab"]);
    expect(WORKSPACE_AREAS.find((a) => a.id === "iot")?.screens).toEqual(["iotHub"]);
    expect(WORKSPACE_AREAS.every((a) => a.available && a.screens.length > 0)).toBe(true);
  });

  it("6. availableWorkspaceAreas zwraca wszystkie 14 dostępnych obszarów", () => {
    const avail = availableWorkspaceAreas();
    expect(avail.length).toBe(14);
    expect(avail.map((a) => a.id)).toContain("electronics");
    expect(avail.map((a) => a.id)).toContain("iot");
    expect(avail.map((a) => a.id)).toContain("business");
  });

  it("7. areaOfScreen i screenLabel poprawnie identyfikują moduły i fallbacki", () => {
    expect(areaOfScreen("web")?.id).toBe("business");
    expect(areaOfScreen("forge")?.id).toBe("desktop");
    expect(screenLabel("web")).toBe("Kreator stron");
    expect(screenLabel("chat")).toBe("Czat główny");
    expect(screenLabel("nieznany_ekran")).toBe("nieznany_ekran");
  });

  it("8. breadcrumbsFor generuje ścieżkę 3-elementową dla modułu i 2-elementową dla czatu", () => {
    expect(breadcrumbsFor("web")).toEqual(["JARVIS", "Biznes", "Kreator stron"]);
    expect(breadcrumbsFor(null)).toEqual(["JARVIS", "Czat główny"]);
  });
});
