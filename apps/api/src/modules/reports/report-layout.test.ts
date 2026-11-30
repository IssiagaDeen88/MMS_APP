import type { ReportData } from "@micka/shared";
import { describe, expect, it } from "vitest";
import { imageSize, needsLandscape, reportLogo } from "./report-layout.js";

const base = (columns: ReportData["columns"], rows: ReportData["rows"] = []): ReportData =>
  ({ columns, rows, totals: null, summary: [], filters: [] }) as unknown as ReportData;

describe("Mise en page des exports", () => {
  it("paysage seulement quand le tableau ne tient pas en largeur sur un A4 portrait", () => {
    const narrow = base([
      { key: "a", header: "Produit", type: "text" },
      { key: "b", header: "Quantité", type: "quantity" },
      { key: "c", header: "Valeur", type: "money" },
    ]);
    expect(needsLandscape(narrow)).toBe(false);

    // Peu de colonnes, mais des en-têtes longs qui ne tiennent pas côte à côte.
    const longHeaders = base(
      ["Désignation complète de l'article", "Quantité vendue sur la période", "Chiffre d'affaires hors remises", "Marge brute estimée sur coût figé", "Stock restant en fin de période"].map(
        (header, i) => ({ key: `k${i}`, header, type: i === 0 ? "text" : "money" }),
      ) as ReportData["columns"],
    );
    expect(needsLandscape(longHeaders)).toBe(true);

    // Un texte très long (désignation) passe à la ligne : il ne force pas le paysage à lui seul.
    const longText = base([{ key: "a", header: "Produit", type: "text" }, { key: "b", header: "Valeur", type: "money" }], [{ a: "x".repeat(300), b: 1000 }]);
    expect(needsLandscape(longText)).toBe(false);
  });

  it("logo : celui de l'entreprise en PNG/JPEG, sinon le logo par défaut ; WebP non lisible ignoré", () => {
    const fallback = reportLogo(null);
    expect(fallback).toMatchObject({ mimeType: "image/png", width: 440, height: 213 });
    expect(imageSize(fallback!.data, "image/png")).toEqual({ width: 440, height: 213 });
    expect(reportLogo({ data: Buffer.from("RIFF0000WEBP"), mimeType: "image/webp" })).toBeNull();
    expect(reportLogo({ data: fallback!.data, mimeType: "image/png" })).toMatchObject({ width: 440, height: 213 });
  });
});
