import { Badge } from "@/components/lists";
import type { Product } from "./data";

const qty = (q: number) => q.toLocaleString("fr-FR", { maximumFractionDigits: 3 });

/** Ce qu'il faut pour afficher le stock (fiche du serveur ou copie locale du téléphone). */
type StockInfo = Pick<Product, "trackStock" | "stockStatus"> & { unit: { symbol: string } | null; stock: { quantity: number } };

/** État du stock d'un produit : rupture, faible, en stock, non suivi. */
export function StockBadge({ p }: { p: StockInfo }) {
  if (!p.trackStock) return <Badge label="Stock non suivi" tone="muted" />;
  const unit = p.unit?.symbol ? ` ${p.unit.symbol}` : "";
  if (p.stockStatus === "out") return <Badge label="Rupture" tone="danger" />;
  if (p.stockStatus === "low") return <Badge label={`Stock faible : ${qty(p.stock.quantity)}${unit}`} tone="warning" />;
  return <Badge label={`En stock : ${qty(p.stock.quantity)}${unit}`} tone="success" />;
}
