import { formatGnf } from "@micka/shared";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert, View } from "react-native";
import { Text } from "@/components/text";
import { GnfField } from "@/components/gnf-field";
import { Chips, InfoRow } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Button, ErrorBanner, Field, styles } from "@/components/ui";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";
import { tenderSuggestions, useCurrentSessionInfo } from "./api";

/** Reçu renvoyé par l'API après un encaissement (champs utiles au mobile). */
export interface Receipt {
  id: string;
  number: string;
  amount: number;
  change: number;
  method: string;
}

export interface PaymentBody {
  amount: number;
  paymentMethodId: string;
  tendered?: number;
  reference: string | null;
}

/**
 * Encaissement d'un montant dû (acompte ou solde d'une prestation, règlement d'une créance client) :
 * un mode de paiement de la caisse ouverte, montant remis et monnaie pour les espèces, référence si exigée.
 * Le serveur revérifie tout (caisse ouverte, montant ≤ reste dû, droit « Enregistrer un encaissement »).
 */
export function PaymentSheet({
  visible,
  title,
  subtitle,
  due,
  amountHint,
  onClose,
  onSubmit,
}: {
  visible: boolean;
  title: string;
  subtitle: string;
  /** Reste dû : montant proposé et plafond du paiement. */
  due: number;
  amountHint: string;
  onClose: () => void;
  onSubmit: (body: PaymentBody) => Promise<Receipt>;
}) {
  const info = useCurrentSessionInfo();
  const methods = info.data?.session?.methods.filter((m) => m.isActive) ?? [];
  const [amount, setAmount] = useState<number | null>(due);
  const [methodId, setMethodId] = useState("");
  const [tendered, setTendered] = useState<number | null>(null);
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const method = methods.find((m) => m.paymentMethodId === methodId) ?? methods.find((m) => m.kind === "CASH") ?? methods[0];
  const isCash = method?.kind === "CASH";
  const change = isCash && tendered !== null && amount !== null ? Math.max(0, tendered - amount) : 0;

  useEffect(() => {
    if (visible) {
      setAmount(due);
      setMethodId("");
      setTendered(null);
      setReference("");
      setError(null);
    }
  }, [visible, due]);

  async function submit() {
    setError(null);
    if (!method) return setError("Ouvrez votre caisse (Ventes → Caisse) pour encaisser.");
    if (amount === null || amount <= 0) return setError("Saisissez le montant payé.");
    if (amount > due) return setError(`Reste dû : ${formatGnf(due)}. Le paiement ne peut pas dépasser ce montant.`);
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    if (isCash && tendered !== null && tendered < amount) return setError("Le montant remis est inférieur au montant payé.");
    setPending(true);
    try {
      const receipt = await onSubmit({
        amount,
        paymentMethodId: method.paymentMethodId,
        ...(isCash && tendered !== null && { tendered }),
        reference: reference.trim() || null,
      });
      onClose();
      Alert.alert(
        "Paiement enregistré",
        `Reçu ${receipt.number} : ${formatGnf(receipt.amount)} (${receipt.method}).${receipt.change > 0 ? `\nMonnaie à rendre : ${formatGnf(receipt.change)}.` : ""}${amount < due ? `\nReste dû : ${formatGnf(due - amount)}.` : ""}`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Le paiement n'a pas pu être enregistré.");
    } finally {
      setPending(false);
    }
  }

  return (
    <Sheet visible={visible} title={title} subtitle={subtitle} onClose={onClose}>
      <ErrorBanner message={error} />
      {info.isLoading ? (
        <ActivityIndicator color={colors.primary} />
      ) : !info.data?.session ? (
        <Text style={styles.muted}>Aucune session de caisse ouverte à votre nom. Ouvrez la caisse (onglet Ventes → Caisse) pour encaisser.</Text>
      ) : (
        <>
          <GnfField label="Montant payé" value={amount} onChange={setAmount} hint={amountHint} />
          <Chips
            value={method?.paymentMethodId ?? ""}
            onChange={(v) => {
              setMethodId(v);
              setTendered(null);
            }}
            options={methods.map((m) => [m.paymentMethodId, m.name])}
          />
          {isCash && amount !== null && amount > 0 && (
            <View style={{ gap: space(2) }}>
              <GnfField label="Montant remis par le client" value={tendered} onChange={setTendered} hint="Facultatif : pour calculer la monnaie à rendre." />
              <Chips value={tendered === null ? "" : String(tendered)} onChange={(v) => setTendered(Number(v))} options={tenderSuggestions(amount).map((v) => [String(v), formatGnf(v, { withCurrency: false })])} />
              {change > 0 && <InfoRow label="Monnaie à rendre" value={formatGnf(change)} strong />}
            </View>
          )}
          {method && !isCash && (
            <Field label={`Référence${method.requiresReference ? "" : " (facultatif)"}`} value={reference} onChangeText={setReference} placeholder="N° de transaction" autoCapitalize="characters" autoCorrect={false} />
          )}
          <Button label="Enregistrer le paiement" onPress={() => void submit()} loading={pending} />
        </>
      )}
    </Sheet>
  );
}
