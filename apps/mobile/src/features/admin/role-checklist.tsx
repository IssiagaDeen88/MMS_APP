import { Pressable, View } from "react-native";
import { CircleCheck } from "@/components/icons";
import { Text } from "@/components/text";
import { styles } from "@/components/ui";
import { colors, radius, space } from "@/lib/theme";
import type { RoleSummary } from "./users-api";

/**
 * Choix des rôles d'un utilisateur (plusieurs possibles). Les rôles désactivés ne sont pas proposés ;
 * un rôle système (Administrateur général) ne peut être donné que par un Administrateur général.
 */
export function RoleChecklist({ roles, value, onChange, canAssignSystem }: { roles: RoleSummary[]; value: string[]; onChange: (ids: string[]) => void; canAssignSystem: boolean }) {
  const shown = roles.filter((r) => r.isActive || value.includes(r.id));
  return (
    <View style={{ gap: space(1.5) }}>
      {shown.map((r) => {
        const checked = value.includes(r.id);
        const locked = r.isSystem && !canAssignSystem;
        return (
          <Pressable
            key={r.id}
            disabled={locked}
            onPress={() => onChange(checked ? value.filter((id) => id !== r.id) : [...value, r.id])}
            accessibilityRole="checkbox"
            accessibilityState={{ checked, disabled: locked }}
            style={({ pressed }) => ({
              flexDirection: "row",
              alignItems: "center",
              gap: space(3),
              minHeight: 48,
              paddingHorizontal: space(3),
              borderRadius: radius.sm,
              borderWidth: 1,
              borderColor: checked ? colors.primary : colors.border,
              backgroundColor: pressed ? colors.muted : checked ? colors.secondary : colors.card,
              opacity: locked ? 0.5 : 1,
            })}
          >
            <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: checked ? 0 : 2, borderColor: colors.border, alignItems: "center", justifyContent: "center" }}>
              {checked && <CircleCheck size={22} color={colors.primary} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ fontSize: 15, fontWeight: checked ? "600" : "400", color: colors.foreground }}>{r.name}</Text>
              {locked ? (
                <Text style={styles.hint}>Réservé à un Administrateur général</Text>
              ) : r.description ? (
                <Text style={styles.hint} numberOfLines={2}>
                  {r.description}
                </Text>
              ) : null}
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}
