import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { ActivityIndicator, Alert } from "react-native";
import { GnfField } from "@/components/gnf-field";
import { Check, Plus } from "@/components/icons";
import { Button, ErrorBanner, Field, Screen } from "@/components/ui";
import { useSupplier, useSupplierActions, type SupplierInput } from "@/features/admin/suppliers-api";
import { useOffline } from "@/features/offline/offline-context";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";

/**
 * Nouveau fournisseur (avec la dette déjà due avant le logiciel, facultative) ou modification d'une fiche (?id=…).
 * Un téléphone déjà utilisé par un autre fournisseur demande une confirmation.
 */
export default function SupplierFormScreen() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const router = useRouter();
  const { online } = useOffline();
  const existing = useSupplier(id);
  const { create, update } = useSupplierActions();
  const [name, setName] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [paymentTerms, setPaymentTerms] = useState("");
  const [notes, setNotes] = useState("");
  const [openingBalance, setOpeningBalance] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(!id);
  const pending = create.isPending || update.isPending;

  // Modification : formulaire prérempli avec la fiche.
  useEffect(() => {
    const s = existing.data;
    if (!s || loaded) return;
    setName(s.name);
    setContactName(s.contactName ?? "");
    setPhone(s.phone ?? "");
    setEmail(s.email ?? "");
    setAddress(s.address ?? "");
    setPaymentTerms(s.paymentTerms ?? "");
    setNotes(s.notes ?? "");
    setLoaded(true);
  }, [existing.data, loaded]);

  async function save(allowDuplicatePhone = false) {
    setError(null);
    if (!online) return setError("Hors connexion : la fiche s'enregistre avec le réseau.");
    if (!name.trim()) return setError("Indiquez le nom du fournisseur.");
    const body: SupplierInput = {
      name: name.trim(),
      contactName: contactName.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
      address: address.trim() || null,
      paymentTerms: paymentTerms.trim() || null,
      notes: notes.trim() || null,
      ...(allowDuplicatePhone && { allowDuplicatePhone: true }),
    };
    try {
      if (id) {
        await update.mutateAsync({ id, ...body });
        router.back();
      } else {
        const created = await create.mutateAsync({ ...body, ...(openingBalance ? { openingBalance } : {}) });
        router.replace({ pathname: "/admin/fournisseurs/[id]", params: { id: created.id } });
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === "PHONE_IN_USE") {
        Alert.alert("Téléphone déjà utilisé", `${err.message} Enregistrer quand même ?`, [
          { text: "Annuler", style: "cancel" },
          { text: "Enregistrer", onPress: () => void save(true) },
        ]);
        return;
      }
      setError(err instanceof ApiError ? err.message : "La fiche n'a pas pu être enregistrée.");
    }
  }

  return (
    <Screen edges={["bottom"]}>
      <Stack.Screen options={{ title: id ? "Modifier le fournisseur" : "Nouveau fournisseur" }} />
      {!loaded ? (
        existing.isError ? (
          <ErrorBanner message={existing.error instanceof ApiError ? existing.error.message : "Fournisseur introuvable."} />
        ) : (
          <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />
        )
      ) : (
        <>
          <Field label="Nom" value={name} onChangeText={setName} placeholder="Ex. Établissements Diallo" maxLength={150} />
          <Field label="Nom du contact (facultatif)" value={contactName} onChangeText={setContactName} autoCapitalize="words" maxLength={150} />
          <Field label="Téléphone (facultatif)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="Ex. 620 00 00 00" />
          <Field label="E-mail (facultatif)" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
          <Field label="Adresse (facultatif)" value={address} onChangeText={setAddress} maxLength={300} />
          <Field label="Conditions de paiement (facultatif)" value={paymentTerms} onChangeText={setPaymentTerms} placeholder="Ex. 30 jours fin de mois" maxLength={200} />
          <Field label="Notes (facultatif)" value={notes} onChangeText={setNotes} multiline maxLength={1000} />
          {!id && (
            <GnfField
              label="Dette de départ (facultatif)"
              hint="Ce que l'entreprise devait déjà à ce fournisseur avant d'utiliser le logiciel."
              value={openingBalance}
              onChange={setOpeningBalance}
            />
          )}
          <ErrorBanner message={error} />
          <Button label={id ? "Enregistrer" : "Créer le fournisseur"} icon={id ? Check : Plus} loading={pending} onPress={() => void save()} />
        </>
      )}
    </Screen>
  );
}
