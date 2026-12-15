import { formatGnf } from "@micka/shared";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { GnfField } from "@/components/gnf-field";
import { Banknote, CircleCheck } from "@/components/icons";
import { Chips, InfoRow } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Text } from "@/components/text";
import { Button, Card, ErrorBanner, Field, styles } from "@/components/ui";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";
import { usePurchasePaymentMethods, useSupplierActions, useUnpaidInvoices, type Supplier, type SupplierPayment } from "./suppliers-api";

const formatDate = (iso: string) => new Date(iso).toLocaleDateString("fr-FR");

/**
 * Règlement d'un fournisseur (droit « Payer les fournisseurs ») : une facture précise ou, sans choix,
 * les factures les plus anciennes d'abord. Si la caisse de l'utilisateur est ouverte, l'argent en sort.
 */
export function SupplierPaymentSheet({ supplier, onClose }: { supplier: Supplier; onClose: () => void }) {
  const { pay } = useSupplierActions();
  const methods = usePurchasePaymentMethods(true);
  const invoices = useUnpaidInvoices(supplier.id, true);
  const [invoiceId, setInvoiceId] = useState("");
  const [amount, setAmount] = useState<number | null>(supplier.balance > 0 ? supplier.balance : null);
  const [methodId, setMethodId] = useState("");
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<SupplierPayment | null>(null);
  const unpaid = invoices.data ?? [];
  const method = methods.data?.find((m) => m.id === methodId) ?? methods.data?.find((m) => m.kind === "CASH") ?? methods.data?.[0];

  function pickInvoice(id: string) {
    setInvoiceId(id);
    const inv = unpaid.find((i) => i.id === id);
    setAmount(inv ? inv.due : supplier.balance > 0 ? supplier.balance : null);
  }

  async function submit() {
    setError(null);
    if (amount === null || amount <= 0) return setError("Saisissez le montant réglé.");
    if (amount > supplier.balance) return setError(`Nous devons ${formatGnf(Math.max(0, supplier.balance))} à ${supplier.name} : le règlement ne peut pas dépasser ce montant.`);
    if (!method) return setError("Choisissez le mode de paiement.");
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    try {
      setDone(
        await pay.mutateAsync({
          supplierId: supplier.id,
          supplierInvoiceId: invoiceId || null,
          amount,
          paymentMethodId: method.id,
          reference: reference.trim() || null,
          note: note.trim() || null,
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Règlement impossible.");
    }
  }

  if (done) {
    return (
      <Sheet visible title="Règlement enregistré" onClose={onClose}>
        <View style={{ gap: space(3), alignItems: "stretch" }}>
          <View style={{ alignItems: "center", gap: space(2) }}>
            <CircleCheck size={44} color={colors.success} />
            <Text style={{ fontSize: 15, textAlign: "center", color: colors.foreground }}>
              {formatGnf(done.amount)} réglés à {done.supplier.name} ({done.method}).
            </Text>
            <Text style={styles.hint}>Dette restante : {formatGnf(Math.max(0, done.supplier.balance))}</Text>
          </View>
          {done.cashSession && <Text style={styles.hint}>Sorti de la caisse « {done.cashSession.cashRegister} » (session ouverte).</Text>}
          <Card>
            {done.allocations.map((a, i) => (
              <InfoRow key={i} label={a.number ? `Facture ${a.number}` : "Solde de départ"} value={formatGnf(a.amount)} />
            ))}
          </Card>
          <Button label="Terminé" onPress={onClose} />
        </View>
      </Sheet>
    );
  }

  return (
    <Sheet
      visible
      full
      title="Régler le fournisseur"
      subtitle={`Nous devons ${formatGnf(Math.max(0, supplier.balance))} à ${supplier.name}. Si votre caisse est ouverte, l'argent en sort.`}
      onClose={() => !pay.isPending && onClose()}
    >
      {methods.isLoading ? (
        <ActivityIndicator color={colors.primary} />
      ) : methods.isError ? (
        <ErrorBanner message={methods.error instanceof ApiError ? methods.error.message : "Impossible de charger les modes de paiement."} />
      ) : (
        <View style={{ gap: space(3) }}>
          {unpaid.length > 0 && (
            <>
              <Text style={styles.label}>Facture réglée</Text>
              <Chips
                value={invoiceId}
                onChange={pickInvoice}
                options={[["", "Les plus anciennes d'abord"] as [string, string], ...unpaid.map((i) => [i.id, `${i.number} · reste ${formatGnf(i.due)}`] as [string, string])]}
              />
              {invoiceId && (
                <Text style={styles.hint}>
                  {(() => {
                    const inv = unpaid.find((i) => i.id === invoiceId)!;
                    return `Facture du ${formatDate(inv.invoiceDate)}${inv.reference ? ` (réf. ${inv.reference})` : ""}${inv.overdue ? " · échéance dépassée" : ""}`;
                  })()}
                </Text>
              )}
            </>
          )}
          <GnfField label="Montant réglé" value={amount} onChange={setAmount} />
          <Text style={styles.label}>Mode de paiement</Text>
          <Chips value={method?.id ?? ""} onChange={setMethodId} options={(methods.data ?? []).map((m) => [m.id, m.name] as [string, string])} />
          {method?.requiresReference && <Field label={`Référence ${method.name}`} value={reference} onChangeText={setReference} maxLength={100} />}
          <Field label="Note (facultatif)" value={note} onChangeText={setNote} maxLength={500} />
          <ErrorBanner message={error} />
          <Button label="Enregistrer le règlement" icon={Banknote} loading={pay.isPending} onPress={() => void submit()} />
        </View>
      )}
    </Sheet>
  );
}
