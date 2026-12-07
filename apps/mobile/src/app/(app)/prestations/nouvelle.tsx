import { formatGnf } from "@micka/shared";
import { useQuery } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { useRouter } from "expo-router";
import { ChevronRight, UserRound, WifiOff, Wrench } from "lucide-react-native";
import { useState } from "react";
import { Alert, FlatList, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { GnfField } from "@/components/gnf-field";
import { Chips, InfoRow, ListRow, ListState, SearchBar } from "@/components/lists";
import { Sheet } from "@/components/sheet";
import { Button, Card, ErrorBanner, Field, Screen, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import type { Customer } from "@/features/data";
import { localAssignees } from "@/features/offline/local-copy";
import { LocalCustomerSheet, LocalServiceSheet } from "@/features/offline/local-pickers";
import { useOffline } from "@/features/offline/offline-context";
import { enqueue } from "@/features/offline/queue";
import { CustomerPickerSheet } from "@/features/sales/cart-sheets";
import { formatDay, isoDate, useAssignees, useServiceCatalog, useServiceOrderActions, type ServiceItem } from "@/features/services/api";
import { ApiError } from "@/lib/api-client";
import { colors, space } from "@/lib/theme";
import { useDebouncedValue } from "@/lib/use-debounced-value";

/**
 * Nouvelle demande de prestation : service, client, besoin, prix convenu, remise, date promise, employé.
 * Hors connexion : services, clients et employés de la copie locale ; la demande est mise dans la file des
 * opérations et créée sur le serveur au retour du réseau (son n° est attribué à ce moment-là).
 */

const DUE_OPTIONS: [string, string][] = [
  ["", "Aucune"],
  ["0", "Aujourd'hui"],
  ["1", "Demain"],
  ["3", "Dans 3 jours"],
  ["7", "Dans 7 jours"],
];

export default function NewServiceOrderScreen() {
  const router = useRouter();
  const { hasPermission, me } = useAuth();
  const { create } = useServiceOrderActions();
  const { online, copy } = useOffline();
  const canAssign = hasPermission("services.assign");
  const onlineAssignees = useAssignees(canAssign && online);
  const offlineAssignees = useQuery({ queryKey: ["local", "assignees"], queryFn: localAssignees, enabled: canAssign && !online, networkMode: "always" });
  const assignees = online ? onlineAssignees : offlineAssignees;
  const [service, setService] = useState<Pick<ServiceItem, "id" | "name" | "price"> | null>(null);
  const [customer, setCustomer] = useState<Pick<Customer, "id" | "name" | "phone"> | null>(null);
  const [queuing, setQueuing] = useState(false);
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState<number | null>(null);
  const [discount, setDiscount] = useState<number | null>(0);
  const [due, setDue] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  const [picking, setPicking] = useState<"service" | "customer" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const total = Math.max(0, (price ?? 0) - (discount ?? 0));

  async function submit() {
    setError(null);
    if (!service) return setError("Choisissez le service demandé.");
    if (price === null) return setError("Saisissez le prix convenu (0 si gratuit).");
    if (discount === null) return setError("Saisissez la remise (0 s'il n'y en a pas).");
    if (discount > price) return setError("La remise ne peut pas dépasser le prix.");
    const body = {
      serviceId: service.id,
      customerId: customer?.id ?? null,
      description: description.trim() || null,
      price,
      discount,
      dueAt: due === "" ? null : isoDate(Number(due)),
      ...(canAssign && assignedToId && { assignedToId }),
    };
    if (!online) return void saveOffline(body);
    try {
      const order = await create.mutateAsync(body);
      router.replace({ pathname: "/prestations/[id]", params: { id: order.id } });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "La prestation n'a pas pu être enregistrée.");
    }
  }

  /** Hors connexion : la demande part dans la file des opérations. */
  async function saveOffline(body: Parameters<typeof create.mutateAsync>[0]) {
    if (!me) return;
    setQueuing(true);
    try {
      const label = `Prestation · ${service!.name}${customer ? ` · ${customer.name}` : ""}`;
      await enqueue(me.user.id, "service_order", label, total, { ...body, clientId: randomUUID(), occurredAt: new Date().toISOString() });
      Alert.alert("Prestation enregistrée sur le téléphone", "Elle sera créée sur le serveur au retour du réseau, qui lui attribuera son numéro.");
      router.back();
    } catch {
      setError("La prestation n'a pas pu être enregistrée sur le téléphone. Réessayez.");
    } finally {
      setQueuing(false);
    }
  }

  if (!online && !copy) {
    return (
      <Screen edges={["bottom"]}>
        <ErrorBanner message="Hors connexion : ce téléphone n'a pas encore de copie du catalogue. Connectez-vous une première fois au réseau pour créer des prestations hors connexion." />
      </Screen>
    );
  }

  return (
    <Screen edges={["bottom"]}>
      {!online && (
        <Card style={{ flexDirection: "row", gap: space(2), alignItems: "center", backgroundColor: "#fff4e0", borderColor: "#f5d9a8" }}>
          <WifiOff size={16} color="#92400e" />
          <Text style={{ flex: 1, fontSize: 13, color: "#92400e" }}>Hors connexion : la prestation sera créée sur le serveur au retour du réseau.</Text>
        </Card>
      )}
      <ErrorBanner message={error} />

      <Picker
        label="Service"
        icon={Wrench}
        value={service ? `${service.name} · ${formatGnf(service.price)}` : null}
        placeholder="Choisir le service"
        onPress={() => setPicking("service")}
      />
      {hasPermission("customers.view") ? (
        <Picker label="Client" icon={UserRound} value={customer ? [customer.name, customer.phone].filter(Boolean).join(" · ") : null} placeholder="Sans client (touchez pour choisir)" onPress={() => setPicking("customer")} />
      ) : (
        <Text style={styles.hint}>Prestation enregistrée sans client (droit « Consulter les clients » nécessaire pour en choisir un).</Text>
      )}

      <Field label="Besoin du client (facultatif)" value={description} onChangeText={setDescription} placeholder="Ex. Réparation écran Samsung A12" multiline style={{ minHeight: 80, textAlignVertical: "top", paddingTop: space(3) }} />

      <View style={{ flexDirection: "row", gap: space(3) }}>
        <View style={{ flex: 1 }}>
          <GnfField label="Prix convenu" value={price} onChange={setPrice} />
        </View>
        <View style={{ flex: 1 }}>
          <GnfField label="Remise" value={discount} onChange={setDiscount} />
        </View>
      </View>

      <View style={{ gap: space(1.5) }}>
        <Text style={styles.label}>Date promise{due !== "" ? ` : ${formatDay(isoDate(Number(due)))}` : ""}</Text>
        <Chips value={due} onChange={setDue} options={DUE_OPTIONS} />
      </View>

      {canAssign && (
        <View style={{ gap: space(1.5) }}>
          <Text style={styles.label}>Attribuer à</Text>
          <Chips
            value={assignedToId}
            onChange={setAssignedToId}
            options={[["", "Personne"] as [string, string], ...(assignees.data ?? []).map((a): [string, string] => [a.id, a.id === me?.user.id ? `${a.fullName} (moi)` : a.fullName])]}
          />
        </View>
      )}

      <Card>
        <InfoRow label="Total de la prestation" value={formatGnf(total)} strong />
        <Text style={styles.hint}>
          {online ? "Acompte et solde s'encaissent ensuite depuis la fiche de la prestation." : "Hors connexion, pas d'acompte : il s'encaisse depuis la fiche, une fois la prestation envoyée."}
        </Text>
      </Card>

      <Button label={online ? "Enregistrer la prestation" : "Enregistrer sur le téléphone"} onPress={() => void submit()} loading={create.isPending || queuing} />

      <LocalServiceSheet
        visible={picking === "service" && !online}
        onClose={() => setPicking(null)}
        onPick={(s) => {
          setService(s);
          setPrice(s.price);
          setPicking(null);
        }}
      />
      <LocalCustomerSheet
        visible={picking === "customer" && !online}
        title="Client de la prestation"
        noneLabel="Sans client"
        noneHint="Le solde devra être payé avant la livraison"
        onClose={() => setPicking(null)}
        onPick={(c) => {
          setCustomer(c);
          setPicking(null);
        }}
      />
      <ServicePickerSheet
        visible={picking === "service" && online}
        onClose={() => setPicking(null)}
        onPick={(s) => {
          setService(s);
          setPrice(s.price);
          setPicking(null);
        }}
      />
      <CustomerPickerSheet
        visible={picking === "customer" && online}
        title="Client de la prestation"
        noneLabel="Sans client"
        noneHint="Le solde devra être payé avant la livraison"
        onClose={() => setPicking(null)}
        onPick={(c) => setCustomer(c)}
      />
    </Screen>
  );
}

function Picker({ label, icon: Icon, value, placeholder, onPress }: { label: string; icon: typeof Wrench; value: string | null; placeholder: string; onPress: () => void }) {
  return (
    <View style={{ gap: space(1.5) }}>
      <Text style={styles.label}>{label}</Text>
      <Pressable onPress={onPress} style={({ pressed }) => [styles.input, { flexDirection: "row", alignItems: "center", gap: space(3) }, pressed && { backgroundColor: colors.muted }]}>
        <Icon size={18} color={colors.primary} />
        <Text style={{ flex: 1, fontSize: 16, color: value ? colors.foreground : colors.mutedForeground }} numberOfLines={1}>
          {value ?? placeholder}
        </Text>
        <ChevronRight size={18} color={colors.mutedForeground} />
      </Pressable>
    </View>
  );
}

function ServicePickerSheet({ visible, onClose, onPick }: { visible: boolean; onClose: () => void; onPick: (s: ServiceItem) => void }) {
  const [text, setText] = useState("");
  const catalog = useServiceCatalog(useDebouncedValue(text, 250));
  return (
    <Sheet visible={visible} title="Service demandé" onClose={onClose} scroll={false} full>
      <SearchBar value={text} onChange={setText} placeholder="Nom du service" />
      <FlatList
        data={catalog.data ?? []}
        keyExtractor={(s) => s.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: space(2), paddingBottom: space(4) }}
        renderItem={({ item: s }) => <ListRow title={s.name} subtitle={s.category?.name ?? s.description} right={formatGnf(s.price)} onPress={() => onPick(s)} />}
        ListEmptyComponent={<ListState loading={catalog.isLoading} error={catalog.error} icon={Wrench} empty={text ? `Aucun service pour « ${text} ».` : "Aucun service au catalogue."} />}
      />
    </Sheet>
  );
}
