import { formatGnf, STOCK_IN_REASONS, STOCK_OUT_REASONS, type PermissionCode } from "@micka/shared";
import { useState } from "react";
import { View } from "react-native";
import { GnfField } from "@/components/gnf-field";
import { ArrowDownToLine, ArrowUpFromLine, Scale, type LucideIcon } from "@/components/icons";
import { Chips } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Button, ErrorBanner, Field, styles } from "@/components/ui";
import type { Product } from "@/features/data";
import { ApiError } from "@/lib/api-client";
import { colors, radius, space } from "@/lib/theme";
import { useStockOperations } from "./stock-api";

export type StockOperation = "entry" | "exit" | "adjust";

const CONFIG: Record<StockOperation, { title: string; icon: LucideIcon; button: string; reasons: readonly string[] }> = {
  entry: { title: "Entrée de stock", icon: ArrowDownToLine, button: "Enregistrer l'entrée", reasons: STOCK_IN_REASONS },
  exit: { title: "Sortie de stock", icon: ArrowUpFromLine, button: "Enregistrer la sortie", reasons: STOCK_OUT_REASONS },
  adjust: { title: "Corriger le stock", icon: Scale, button: "Corriger le stock", reasons: [] },
};

const toNumber = (v: string) => Number(v.replace(/\s/g, "").replace(",", "."));
export const formatQty = (q: number, unit?: string | null) => `${q.toLocaleString("fr-FR", { maximumFractionDigits: 3 })}${unit ? ` ${unit}` : ""}`;

/** Les opérations que l'utilisateur peut faire (Entrée et Sortie : stock.create ; Corriger : stock.adjust). */
export function allowedOperations(hasPermission: (p: PermissionCode) => boolean): StockOperation[] {
  return [...(hasPermission("stock.create") ? (["entry", "exit"] as const) : []), ...(hasPermission("stock.adjust") ? (["adjust"] as const) : [])];
}

/** Boutons Entrée / Sortie / Corriger d'un produit suivi en stock. */
export function StockOperationButtons({ operations, onPick }: { operations: StockOperation[]; onPick: (op: StockOperation) => void }) {
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space(2) }}>
      {operations.map((op) => (
        <View key={op} style={{ flexGrow: 1, flexBasis: "30%" }}>
          <Button label={op === "entry" ? "Entrée" : op === "exit" ? "Sortie" : "Corriger"} icon={CONFIG[op].icon} variant="outline" onPress={() => onPick(op)} />
        </View>
      ))}
    </View>
  );
}

/** Entrée, sortie ou correction de stock d'un produit, avec motif obligatoire (comme sur le Web). */
export function StockOperationSheet({ product, operation, onClose, onDone }: { product: Product; operation: StockOperation; onClose: () => void; onDone?: (message: string) => void }) {
  const ops = useStockOperations();
  const config = CONFIG[operation];
  const unit = product.unit?.symbol ?? null;
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState<number | null>(product.stock.averageCost || product.purchasePrice);
  const [reasonChoice, setReasonChoice] = useState<string>(config.reasons[0] ?? "");
  const [otherReason, setOtherReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const pending = ops.entry.isPending || ops.exit.isPending || ops.adjust.isPending;

  const qty = quantity.trim() === "" ? null : toNumber(quantity);
  const reason = operation === "adjust" || reasonChoice === "Autre" ? otherReason.trim() : reasonChoice;
  const current = product.stock.quantity;
  const after = qty === null || Number.isNaN(qty) ? null : operation === "entry" ? current + qty : operation === "exit" ? current - qty : qty;
  const difference = operation === "adjust" && after !== null ? Math.round((after - current) * 1000) / 1000 : null;

  async function submit() {
    setError(null);
    if (qty === null || Number.isNaN(qty) || qty < 0 || (operation !== "adjust" && qty === 0)) return setError("Saisissez une quantité valide.");
    if (product.unit && !product.unit.allowsDecimal && !Number.isInteger(qty)) return setError(`Quantité entière uniquement (${product.unit.name}).`);
    if (!reason) return setError(operation === "adjust" ? "Indiquez le motif de la correction." : "Précisez le motif.");
    if (operation === "entry" && unitCost === null) return setError("Saisissez le coût unitaire (nombre entier de GNF).");
    try {
      if (operation === "entry") await ops.entry.mutateAsync({ productId: product.id, quantity: qty, unitCost: unitCost ?? 0, reason });
      else if (operation === "exit") await ops.exit.mutateAsync({ productId: product.id, quantity: qty, reason });
      else await ops.adjust.mutateAsync({ productId: product.id, countedQuantity: qty, reason });
      onDone?.(`${config.title} enregistrée : ${product.name}.`);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Une erreur inattendue est survenue.");
    }
  }

  return (
    <Sheet visible title={config.title} subtitle={`${product.name} · stock actuel : ${formatQty(current, unit)}`} onClose={() => !pending && onClose()}>
      <View style={{ gap: space(3) }}>
        <Field
          label={operation === "adjust" ? `Quantité réellement constatée${unit ? ` (${unit})` : ""}` : `Quantité${unit ? ` (${unit})` : ""}`}
          hint={product.unit && !product.unit.allowsDecimal ? "Nombre entier uniquement." : undefined}
          value={quantity}
          onChangeText={setQuantity}
          keyboardType="decimal-pad"
          autoFocus
        />
        {operation === "entry" && <GnfField label="Coût unitaire" hint="Sert au calcul du coût moyen (CUMP)." value={unitCost} onChange={setUnitCost} />}
        {operation !== "adjust" && (
          <>
            <Text style={styles.label}>Motif</Text>
            <Chips value={reasonChoice} onChange={setReasonChoice} options={config.reasons.map((r) => [r, r] as [string, string])} />
          </>
        )}
        {(operation === "adjust" || reasonChoice === "Autre") && (
          <Field
            label={operation === "adjust" ? "Motif de la correction" : "Précisez le motif"}
            placeholder={operation === "adjust" ? "Ex. recomptage après livraison" : undefined}
            value={otherReason}
            onChangeText={setOtherReason}
            maxLength={200}
          />
        )}
        {after !== null && (
          <View style={{ padding: space(3), borderRadius: radius.sm, borderWidth: 1, borderColor: after < 0 ? colors.destructive : colors.border, backgroundColor: after < 0 ? colors.destructiveSoft : colors.muted }}>
            <Text style={{ fontSize: 14, color: colors.foreground }}>
              Stock après l'opération : <Text style={{ fontWeight: "700" }}>{formatQty(after, unit)}</Text>
            </Text>
            {difference !== null && difference !== 0 && (
              <Text style={{ fontSize: 13, color: difference < 0 ? colors.destructive : colors.success }}>
                Écart {difference > 0 ? "+" : ""}
                {formatQty(difference, unit)}
                {product.stock.averageCost > 0 ? `, soit ${formatGnf(Math.round(difference * product.stock.averageCost))}` : ""}
              </Text>
            )}
            {operation === "exit" && qty !== null && !Number.isNaN(qty) && product.stock.averageCost > 0 && (
              <Text style={styles.hint}>Valeur sortie : {formatGnf(Math.round(qty * product.stock.averageCost))}</Text>
            )}
          </View>
        )}
        <ErrorBanner message={error} />
        <Button label={config.button} icon={config.icon} loading={pending} onPress={() => void submit()} />
      </View>
    </Sheet>
  );
}
