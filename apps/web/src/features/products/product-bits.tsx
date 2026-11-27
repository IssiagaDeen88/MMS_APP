import { AlertTriangle, ImageOff, Package, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { Product, StockStatus } from "./api";

/** Quantité avec son unité : « 12,5 kg », « 24 pce ». */
export function formatQuantity(quantity: number, unit: Product["unit"]): string {
  const text = quantity.toLocaleString("fr-FR", { maximumFractionDigits: 3 });
  return unit ? `${text} ${unit.symbol}` : text;
}

export function StockBadge({ status }: { status: StockStatus }) {
  if (status === "out")
    return (
      <Badge variant="destructive">
        <XCircle />
        Rupture
      </Badge>
    );
  if (status === "low")
    return (
      <Badge variant="warning">
        <AlertTriangle />
        Stock faible
      </Badge>
    );
  if (status === "untracked") return <Badge variant="muted">Sans stock</Badge>;
  return <Badge variant="success">En stock</Badge>;
}

export function ProductThumb({ product, className }: { product: Pick<Product, "imageUrl" | "name">; className?: string }) {
  return (
    <span className={cn("flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted", className)}>
      {product.imageUrl ? (
        <img src={product.imageUrl} alt="" loading="lazy" className="size-full bg-white object-contain p-0.5" />
      ) : (
        <Package className="size-5 text-muted-foreground" />
      )}
    </span>
  );
}

export function NoImage() {
  return (
    <div className="flex size-full flex-col items-center justify-center gap-2 text-muted-foreground">
      <ImageOff className="size-8" />
      <span className="text-xs">Aucune image</span>
    </div>
  );
}
