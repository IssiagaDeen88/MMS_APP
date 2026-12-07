import { formatGnf } from "@micka/shared";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { GnfField } from "@/components/gnf-field";
import { Chips } from "@/components/lists";
import { Text } from "@/components/text";
import { Button, ErrorBanner, Field, Screen, styles } from "@/components/ui";
import { useExpenseActions, useExpenseCategories, useExpenseMethods } from "@/features/expenses/api";
import { formatDay, isoDate } from "@/features/services/api";
import { useOffline } from "@/features/offline/offline-context";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

/**
 * Nouvelle dépense : catégorie, montant, mode de paiement, description, date, référence si le mode l'exige.
 * Le serveur décide : payée aussitôt (sous le seuil) ou « À valider » (au-delà), et refuse si le mode
 * ou la caisse ouverte n'a pas assez d'argent.
 */

const DATE_OPTIONS: [string, string][] = [
  ["0", "Aujourd'hui"],
  ["-1", "Hier"],
  ["-2", "Avant-hier"],
];

export default function NewExpenseScreen() {
  const router = useRouter();
  const { online } = useOffline();
  const categories = useExpenseCategories();
  const methods = useExpenseMethods();
  const { create } = useExpenseActions();
  const [categoryId, setCategoryId] = useState("");
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState<number | null>(null);
  const [description, setDescription] = useState("");
  const [day, setDay] = useState("0");
  const [reference, setReference] = useState("");
  const [error, setError] = useState<string | null>(null);

  // Mode proposé par défaut : les espèces.
  const methodList = methods.data ?? [];
  const selectedMethodId = methodId || (methodList.find((m) => m.kind === "CASH") ?? methodList[0])?.id || "";
  const method = methodList.find((m) => m.id === selectedMethodId);

  async function submit() {
    setError(null);
    if (!online) return setError("Hors connexion : une dépense s'enregistre avec le réseau.");
    if (!categoryId) return setError("Choisissez la catégorie de la dépense.");
    if (!amount || amount <= 0) return setError("Saisissez le montant de la dépense.");
    if (!method) return setError("Choisissez le mode de paiement.");
    if (description.trim().length === 0) return setError("Décrivez la dépense (ex. « Carburant groupe électrogène »).");
    if (method.requiresReference && !reference.trim()) return setError(`Indiquez la référence de la transaction ${method.name}.`);
    try {
      const expense = await create.mutateAsync({
        categoryId,
        paymentMethodId: method.id,
        amount,
        description: description.trim(),
        expenseDate: isoDate(Number(day)),
        reference: reference.trim() || null,
      });
      router.replace({ pathname: "/depenses/[id]", params: { id: expense.id, created: "1" } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "La dépense n'a pas pu être enregistrée.");
    }
  }

  if (categories.isLoading || methods.isLoading) return <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />;
  if (categories.isError || methods.isError) {
    return (
      <Screen edges={["bottom"]}>
        <ErrorBanner message={online ? "Catégories ou modes de paiement indisponibles." : "Hors connexion : une dépense s'enregistre avec le réseau."} />
        <Button label="Réessayer" variant="outline" onPress={() => void Promise.all([categories.refetch(), methods.refetch()])} />
      </Screen>
    );
  }

  return (
    <Screen edges={["bottom"]}>
      <ErrorBanner message={error} />

      <View style={{ gap: space(1.5) }}>
        <Text style={styles.label}>Catégorie</Text>
        {categories.data?.length ? (
          <Chips value={categoryId} onChange={setCategoryId} options={categories.data.map((c): [string, string] => [c.id, c.name])} />
        ) : (
          <Text style={styles.hint}>Aucune catégorie de dépense : l'administrateur doit en créer sur le Web (Finances → Catégories).</Text>
        )}
      </View>

      <GnfField label="Montant" value={amount} onChange={setAmount} />

      <View style={{ gap: space(1.5) }}>
        <Text style={styles.label}>Payée par</Text>
        <Chips value={selectedMethodId} onChange={setMethodId} options={methodList.map((m): [string, string] => [m.id, m.name])} />
      </View>
      {method?.requiresReference && <Field label={`Référence ${method.name}`} value={reference} onChangeText={setReference} placeholder="N° de la transaction" autoCapitalize="characters" />}

      <Field
        label="Description"
        value={description}
        onChangeText={setDescription}
        placeholder="Ex. Carburant groupe électrogène"
        multiline
        maxLength={500}
        style={{ minHeight: 80, textAlignVertical: "top", paddingTop: space(3) }}
      />

      <View style={{ gap: space(1.5) }}>
        <Text style={styles.label}>Date de la dépense : {formatDay(isoDate(Number(day)))}</Text>
        <Chips value={day} onChange={setDay} options={DATE_OPTIONS} />
      </View>

      <Text style={styles.hint}>
        Payée aussitôt jusqu'au seuil fixé par l'administrateur (l'argent sort de votre caisse si elle est ouverte) ; au-delà, elle attend la validation d'un responsable.
      </Text>

      <Button label={amount ? `Enregistrer la dépense de ${formatGnf(amount)}` : "Enregistrer la dépense"} onPress={() => void submit()} loading={create.isPending} />
    </Screen>
  );
}
