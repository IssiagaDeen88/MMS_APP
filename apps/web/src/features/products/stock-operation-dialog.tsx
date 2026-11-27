import { formatGnf, STOCK_IN_REASONS, STOCK_OUT_REASONS } from "@micka/shared";
import { AlertCircle, ArrowDownToLine, ArrowUpFromLine, Loader2, Scale } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Field } from "@/components/form-section";
import { GnfInput } from "@/components/gnf-input";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { ApiError } from "@/lib/api-client";
import { cn } from "@/lib/utils";
import type { ProductDetail } from "./api";
import { formatQuantity } from "./product-bits";
import { useStockOperations } from "./stock-api";

export type StockOperation = "entry" | "exit" | "adjust";

const CONFIG = {
  entry: { title: "Entrée de stock", icon: ArrowDownToLine, button: "Enregistrer l'entrée", reasons: STOCK_IN_REASONS },
  exit: { title: "Sortie de stock", icon: ArrowUpFromLine, button: "Enregistrer la sortie", reasons: STOCK_OUT_REASONS },
  adjust: { title: "Corriger le stock", icon: Scale, button: "Corriger le stock", reasons: [] as readonly string[] },
} as const;

const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));

/** Entrée, sortie ou correction de stock d'un produit, avec motif obligatoire. */
export function StockOperationDialog({ product, operation, onClose }: { product: ProductDetail; operation: StockOperation; onClose: () => void }) {
  const ops = useStockOperations();
  const config = CONFIG[operation];
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState<number | null>(product.stock.averageCost || product.purchasePrice);
  const [reasonChoice, setReasonChoice] = useState<string>(config.reasons[0] ?? "");
  const [otherReason, setOtherReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pending = ops.entry.isPending || ops.exit.isPending || ops.adjust.isPending;

  const qty = quantity.trim() === "" ? null : toNumber(quantity);
  const reason = operation === "adjust" || reasonChoice === "Autre" ? otherReason.trim() : reasonChoice;
  const after =
    qty === null || Number.isNaN(qty) ? null : operation === "entry" ? product.stock.quantity + qty : operation === "exit" ? product.stock.quantity - qty : qty;
  const difference = operation === "adjust" && after !== null ? Math.round((after - product.stock.quantity) * 1000) / 1000 : null;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (qty === null || Number.isNaN(qty) || qty < 0 || (operation !== "adjust" && qty === 0)) return setError("Saisissez une quantité valide.");
    if (!reason) return setError(operation === "adjust" ? "Indiquez le motif de la correction." : "Précisez le motif.");
    if (operation === "entry" && unitCost === null) return setError("Saisissez le coût unitaire (nombre entier de GNF).");
    try {
      if (operation === "entry") await ops.entry.mutateAsync({ productId: product.id, quantity: qty, unitCost: unitCost ?? 0, reason });
      else if (operation === "exit") await ops.exit.mutateAsync({ productId: product.id, quantity: qty, reason });
      else await ops.adjust.mutateAsync({ productId: product.id, countedQuantity: qty, reason });
      toast.success(`${config.title} enregistrée.`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent>
        <div className="flex size-11 items-center justify-center rounded-xl bg-secondary text-primary">
          <config.icon className="size-6" />
        </div>
        <DialogTitle>{config.title}</DialogTitle>
        <DialogDescription>
          {product.name} · stock actuel : <strong className="text-foreground">{formatQuantity(product.stock.quantity, product.unit)}</strong>
        </DialogDescription>

        <form onSubmit={submit} noValidate className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertCircle />
              <span>{error}</span>
            </Alert>
          )}
          <div className={cn("grid gap-4", operation === "entry" && "sm:grid-cols-2")}>
            <Field
              id="op-qty"
              label={operation === "adjust" ? `Quantité réellement constatée${product.unit ? ` (${product.unit.symbol})` : ""}` : `Quantité${product.unit ? ` (${product.unit.symbol})` : ""}`}
              hint={product.unit && !product.unit.allowsDecimal ? "Nombre entier uniquement." : undefined}
            >
              <Input id="op-qty" inputMode="decimal" autoFocus value={quantity} onChange={(e) => setQuantity(e.target.value)} />
            </Field>
            {operation === "entry" && (
              <Field id="op-cost" label="Coût unitaire" hint="Sert au calcul du coût moyen (CUMP).">
                <GnfInput id="op-cost" value={unitCost} onChange={setUnitCost} />
              </Field>
            )}
          </div>

          {operation !== "adjust" && (
            <Field id="op-reason" label="Motif">
              <NativeSelect id="op-reason" value={reasonChoice} onChange={(e) => setReasonChoice(e.target.value)}>
                {config.reasons.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {(operation === "adjust" || reasonChoice === "Autre") && (
            <Field id="op-other" label={operation === "adjust" ? "Motif de la correction" : "Précisez le motif"}>
              <Input id="op-other" value={otherReason} placeholder={operation === "adjust" ? "Ex. recomptage après livraison" : undefined} onChange={(e) => setOtherReason(e.target.value)} />
            </Field>
          )}

          {after !== null && (
            <div className={cn("rounded-lg border p-3 text-sm", after < 0 ? "border-destructive/40 bg-destructive/5" : "bg-muted/50")}>
              Stock après l'opération : <strong>{formatQuantity(after, product.unit)}</strong>
              {difference !== null && difference !== 0 && (
                <span className={difference < 0 ? "text-destructive" : "text-success"}>
                  {" "}
                  (écart {difference > 0 ? "+" : ""}
                  {formatQuantity(difference, product.unit)}
                  {product.stock.averageCost > 0 && `, soit ${formatGnf(Math.round(difference * product.stock.averageCost))}`})
                </span>
              )}
              {operation === "exit" && qty !== null && product.stock.averageCost > 0 && (
                <span className="text-muted-foreground"> · valeur sortie {formatGnf(Math.round(qty * product.stock.averageCost))}</span>
              )}
            </div>
          )}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
              Annuler
            </Button>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="animate-spin" />}
              {config.button}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
