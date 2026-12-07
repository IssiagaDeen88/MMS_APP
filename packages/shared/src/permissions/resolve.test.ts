import { describe, expect, it } from "vitest";
import { PERMISSION_CODES, PERMISSIONS, isPermissionCode } from "./catalog.js";
import { resolvePermissions, resolveScopedPermissions, widestScope } from "./resolve.js";
import { ROLE_TEMPLATES } from "./templates.js";

/** Permissions effectives d'un utilisateur (section 3.5) : rôles cumulés, ajouts, retraits prioritaires, refus par défaut. */

describe("resolvePermissions", () => {
  it("cumule les rôles ; rien n'est accordé par défaut", () => {
    expect(resolvePermissions([]).size).toBe(0);
    const p = resolvePermissions([["sales.view", "sales.create"], ["sales.view", "stock.view"]]);
    expect([...p].sort()).toEqual(["sales.create", "sales.view", "stock.view"]);
  });

  it("un ajout individuel s'ajoute ; un retrait l'emporte toujours, même sur un ajout", () => {
    const p = resolvePermissions(
      [["sales.view", "sales.create"]],
      [
        { code: "cash.view", granted: true },
        { code: "sales.create", granted: false },
        { code: "stock.view", granted: true },
        { code: "stock.view", granted: false },
      ],
    );
    expect([...p].sort()).toEqual(["cash.view", "sales.view"]);
  });
});

describe("resolveScopedPermissions", () => {
  it("même permission par plusieurs rôles : le périmètre le plus large", () => {
    const p = resolveScopedPermissions([[{ code: "sales.view", scope: "own" }], [{ code: "sales.view", scope: "branch" }], [{ code: "sales.view", scope: "own" }]]);
    expect(p.get("sales.view")).toBe("branch");
  });

  it("ajout individuel : son périmètre remplace celui des rôles, « all » par défaut", () => {
    const p = resolveScopedPermissions(
      [[{ code: "sales.view", scope: "all" }]],
      [
        { code: "sales.view", granted: true, scope: "own" },
        { code: "cash.view", granted: true },
        { code: "stock.view", granted: true, scope: null },
      ],
    );
    expect(Object.fromEntries(p)).toEqual({ "sales.view": "own", "cash.view": "all", "stock.view": "all" });
  });

  it("ajout sans périmètre d'une permission déjà accordée : garde le périmètre du rôle", () => {
    const p = resolveScopedPermissions([[{ code: "sales.view", scope: "branch" }]], [{ code: "sales.view", granted: true }]);
    expect(p.get("sales.view")).toBe("branch");
  });

  it("retrait individuel : la permission disparaît quel que soit l'ordre", () => {
    const p = resolveScopedPermissions(
      [[{ code: "sales.view", scope: "all" }]],
      [
        { code: "sales.view", granted: false },
        { code: "sales.view", granted: true, scope: "all" },
      ],
    );
    expect(p.has("sales.view")).toBe(false);
  });

  it("widestScope", () => {
    expect(widestScope("own", "all")).toBe("all");
    expect(widestScope("branch", "own")).toBe("branch");
    expect(widestScope("own", "own")).toBe("own");
  });
});

describe("catalogue et modèles de rôles", () => {
  it("chaque modèle n'utilise que des permissions du catalogue, sans doublon", () => {
    for (const t of ROLE_TEMPLATES) {
      const codes = t.permissions.map((p) => p.code);
      for (const c of codes) expect(isPermissionCode(c), `${t.key} : ${c}`).toBe(true);
      expect(new Set(codes).size, t.key).toBe(codes.length);
    }
  });

  it("codes du catalogue reconnus, codes inconnus refusés", () => {
    expect(PERMISSION_CODES.length).toBe(Object.keys(PERMISSIONS).length);
    expect(isPermissionCode("sales.view")).toBe(true);
    expect(isPermissionCode("sales.everything")).toBe(false);
  });
});
