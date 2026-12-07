import { formatGnf } from "@micka/shared";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { CloudUpload, RotateCcw, Trash2 } from "lucide-react-native";
import { useEffect } from "react";
import { Alert, FlatList, RefreshControl, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Badge, ListState } from "@/components/lists";
import { Text } from "@/components/text";
import { Button, Card, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { useOffline } from "@/features/offline/offline-context";
import { deleteOperation, listOperations, onQueueChange, retryOperation, type Operation } from "@/features/offline/queue";
import { formatDateTime } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";

/**
 * Opérations faites hors connexion : à envoyer, refusées (motif du serveur, « Renvoyer » ou « Supprimer »),
 * envoyées (n° de facture ou de prestation, gardées 7 jours).
 */

const STATUS: Record<Operation["status"], { label: string; tone: "warning" | "danger" | "success" }> = {
  pending: { label: "À envoyer", tone: "warning" },
  refused: { label: "Refusée", tone: "danger" },
  sent: { label: "Envoyée", tone: "success" },
};

export default function OperationsScreen() {
  const { me } = useAuth();
  const userId = me?.user.id ?? "";
  const { online, syncing, syncNow, queue } = useOffline();
  const ops = useQuery({ queryKey: ["local", "operations", userId], queryFn: () => listOperations(userId), networkMode: "always", enabled: !!userId });
  const { refetch } = ops;
  useEffect(() => onQueueChange(() => void refetch()), [refetch]);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <FlatList
        data={ops.data ?? []}
        keyExtractor={(o) => o.id}
        contentContainerStyle={[styles.content, { gap: space(2.5) }]}
        ListHeaderComponent={
          <View style={{ gap: space(3) }}>
            <Text style={styles.muted}>
              {!online
                ? "Hors connexion : les opérations partiront toutes seules au retour du réseau."
                : queue.pending > 0
                  ? "Le réseau est là : les opérations en attente sont envoyées."
                  : "Toutes les opérations ont été traitées."}
            </Text>
            {online && queue.pending > 0 && <Button label="Envoyer maintenant" icon={CloudUpload} onPress={() => void syncNow()} loading={syncing} />}
          </View>
        }
        renderItem={({ item }) => <OperationRow op={item} />}
        ListEmptyComponent={<ListState loading={ops.isLoading} error={null} icon={CloudUpload} empty="Aucune opération faite hors connexion." />}
        refreshControl={<RefreshControl refreshing={syncing} colors={[colors.primary]} onRefresh={() => void syncNow()} />}
      />
    </SafeAreaView>
  );
}

function OperationRow({ op }: { op: Operation }) {
  const router = useRouter();
  const status = STATUS[op.status];

  function confirmDelete() {
    Alert.alert(
      "Supprimer cette opération ?",
      op.kind === "sale" ? "La vente ne sera jamais enregistrée sur le serveur. À faire seulement si elle a été réglée autrement (annulée, refaite en ligne)." : "La prestation ne sera jamais enregistrée sur le serveur.",
      [
        { text: "Annuler", style: "cancel" },
        { text: "Supprimer", style: "destructive", onPress: () => void deleteOperation(op.id) },
      ],
    );
  }

  const open = op.result
    ? () => router.push(op.kind === "sale" ? { pathname: "/ventes/[id]", params: { id: op.result!.id } } : { pathname: "/prestations/[id]", params: { id: op.result!.id } })
    : undefined;

  return (
    <Card style={{ gap: space(2), padding: space(3), borderRadius: radius.md, ...(op.status === "refused" && { borderColor: colors.destructive }) }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space(3) }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }}>{op.label}</Text>
          <Text style={styles.hint}>
            {formatDateTime(op.createdAt)}
            {op.result ? ` · ${op.result.number}` : ""}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: space(1) }}>
          <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground }}>{formatGnf(op.amount)}</Text>
          <Badge label={status.label} tone={status.tone} />
        </View>
      </View>
      {op.error && <Text style={{ fontSize: 14, color: op.status === "refused" ? colors.destructive : "#92400e" }}>{op.error}</Text>}
      {op.status === "refused" && (
        <View style={{ flexDirection: "row", gap: space(2) }}>
          <View style={{ flex: 1 }}>
            <Button label="Renvoyer" variant="outline" icon={RotateCcw} onPress={() => void retryOperation(op.id)} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="Supprimer" variant="ghost" icon={Trash2} onPress={confirmDelete} />
          </View>
        </View>
      )}
      {open && <Button label={op.kind === "sale" ? "Voir la vente" : "Voir la prestation"} variant="ghost" onPress={open} />}
    </Card>
  );
}
