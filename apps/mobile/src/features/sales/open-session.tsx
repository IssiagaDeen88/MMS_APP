import { Lock, Store, TriangleAlert } from "lucide-react-native";
import { useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { GnfField } from "@/components/gnf-field";
import { Button, Card, ErrorBanner, styles } from "@/components/ui";
import { useAuth } from "@/features/auth/auth-context";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { colors, radius, space } from "@/lib/theme";
import { useOpenSession, useRegisters, type CurrentSessionInfo } from "./api";

/**
 * Aucune session de caisse ouverte : message, puis ouverture (choix de la caisse, fond de caisse)
 * pour qui a le droit « Ouvrir / clôturer une session de caisse ». Mêmes règles que le Web.
 */
export function OpenSessionCard({ info }: { info: CurrentSessionInfo }) {
  const { hasPermission } = useAuth();
  const canOpen = hasPermission("cash.open_close");
  const registers = useRegisters(canOpen && !info.cashDayOver);
  const open = useOpenSession();
  const [registerId, setRegisterId] = useState("");
  const [float, setFloat] = useState<number | null>(0);
  const [error, setError] = useState<string | null>(null);
  const free = registers.data?.filter((r) => !r.openSession) ?? [];
  const selected = registerId || free[0]?.id || "";

  async function submit() {
    setError(null);
    if (!selected) return setError("Choisissez une caisse.");
    if (float === null) return setError("Saisissez le fond de caisse (0 s'il n'y en a pas).");
    try {
      await open.mutateAsync({ cashRegisterId: selected, openingFloat: float });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Ouverture impossible.");
    }
  }

  const notice = (icon: typeof Lock, text: string, tone: "warning" | "muted" = "muted") => {
    const Icon = icon;
    return (
      <Card style={{ flexDirection: "row", gap: space(3), alignItems: "flex-start", ...(tone === "warning" && { backgroundColor: "#fff4e0", borderColor: "#f5d9a8" }) }}>
        <Icon size={20} color={tone === "warning" ? "#92400e" : colors.mutedForeground} />
        <Text style={{ flex: 1, fontSize: 14, color: tone === "warning" ? "#92400e" : colors.foreground }}>{text}</Text>
      </Card>
    );
  };

  return (
    <View style={{ gap: space(3) }}>
      {info.lastAutoClosed &&
        notice(
          TriangleAlert,
          `Votre session sur « ${info.lastAutoClosed.cashRegister} » a été clôturée automatiquement le ${formatDateTime(info.lastAutoClosed.closedAt)}. L'administrateur comptera cette caisse.`,
          "warning",
        )}
      {!canOpen ? (
        notice(Lock, "Aucune session de caisse ouverte à votre nom. Demandez à un responsable de vous donner le droit d'ouvrir une caisse.")
      ) : info.cashDayOver ? (
        notice(Lock, "La journée de caisse est terminée (clôture automatique à 23 h 55). Vous pourrez ouvrir une nouvelle session après minuit.")
      ) : (
        <Card style={{ gap: space(4) }}>
          <View style={{ gap: space(1) }}>
            <Text style={{ fontSize: 17, fontWeight: "700", color: colors.foreground }}>Ouvrir une session de caisse</Text>
            <Text style={styles.muted}>Toutes vos ventes seront rattachées à cette session jusqu'à sa clôture (automatique à 23 h 55 chaque soir).</Text>
          </View>
          <ErrorBanner message={error} />
          {registers.isLoading ? (
            <ActivityIndicator color={colors.primary} />
          ) : registers.isError ? (
            <ErrorBanner message={registers.error instanceof ApiError ? registers.error.message : "Caisses introuvables."} />
          ) : (
            <View style={{ gap: space(2) }}>
              <Text style={styles.label}>Caisse</Text>
              {(registers.data ?? []).map((r) => {
                const active = r.id === selected;
                const busy = !!r.openSession;
                return (
                  <Pressable
                    key={r.id}
                    disabled={busy}
                    onPress={() => setRegisterId(r.id)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active, disabled: busy }}
                    style={{ flexDirection: "row", alignItems: "center", gap: space(3), padding: space(3), borderRadius: radius.sm, borderWidth: active ? 2 : 1, borderColor: active ? colors.primary : colors.border, backgroundColor: busy ? colors.muted : colors.card }}
                  >
                    <Store size={20} color={busy ? colors.mutedForeground : colors.primary} />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: "600", color: busy ? colors.mutedForeground : colors.foreground }}>{r.name}</Text>
                      {r.openSession && <Text style={styles.hint}>Déjà ouverte par {r.openSession.openedBy.fullName}</Text>}
                    </View>
                  </Pressable>
                );
              })}
              {free.length === 0 && <Text style={styles.hint}>Toutes les caisses sont déjà ouvertes.</Text>}
            </View>
          )}
          <GnfField label="Fond de caisse (espèces)" value={float} onChange={setFloat} hint="Espèces présentes dans la caisse à l'ouverture." />
          <Button label="Ouvrir la caisse" onPress={() => void submit()} loading={open.isPending} disabled={!selected} />
        </Card>
      )}
    </View>
  );
}
