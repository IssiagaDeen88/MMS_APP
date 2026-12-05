import { ChevronRight, Search, X, type LucideIcon } from "lucide-react-native";
import type { ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, View } from "react-native";
import { Text, TextInput } from "@/components/text";
import { colors, radius, space } from "@/lib/theme";
import { ErrorBanner, styles } from "./ui";
import { ApiError } from "@/lib/api-client";

/** Éléments communs des listes : recherche, filtres, lignes, badges, états vides. */

export function SearchBar({ value, onChange, placeholder, right }: { value: string; onChange: (v: string) => void; placeholder: string; right?: ReactNode }) {
  return (
    <View style={{ flexDirection: "row", gap: space(2), alignItems: "center" }}>
      <View style={{ flex: 1, justifyContent: "center" }}>
        <Search size={18} color={colors.mutedForeground} style={{ position: "absolute", left: space(3), zIndex: 1 }} />
        <TextInput
          value={value}
          onChangeText={onChange}
          placeholder={placeholder}
          placeholderTextColor={colors.mutedForeground}
          autoCorrect={false}
          returnKeyType="search"
          style={[styles.input, { paddingLeft: space(10), paddingRight: value ? space(10) : space(3) }]}
        />
        {value ? (
          <Pressable onPress={() => onChange("")} accessibilityLabel="Effacer la recherche" style={{ position: "absolute", right: space(1), padding: space(2) }}>
            <X size={18} color={colors.mutedForeground} />
          </Pressable>
        ) : null}
      </View>
      {right}
    </View>
  );
}

export function Chips<K extends string>({ value, onChange, options }: { value: K; onChange: (v: K) => void; options: [K, string][] }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space(2) }}>
      {options.map(([key, label]) => {
        const active = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            style={{ paddingHorizontal: space(3.5), paddingVertical: space(2), borderRadius: 999, backgroundColor: active ? colors.primary : colors.card, borderWidth: 1, borderColor: active ? colors.primary : colors.border }}
          >
            <Text style={{ fontSize: 14, fontWeight: "600", color: active ? colors.primaryForeground : colors.foreground }}>{label}</Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

type Tone = "success" | "warning" | "danger" | "muted";
const TONES: Record<Tone, { bg: string; fg: string }> = {
  success: { bg: "#e7f6ec", fg: "#166534" },
  warning: { bg: "#fff4e0", fg: "#92400e" },
  danger: { bg: colors.destructiveSoft, fg: colors.destructive },
  muted: { bg: colors.muted, fg: colors.mutedForeground },
};

export function Badge({ label, tone }: { label: string; tone: Tone }) {
  return (
    <View style={{ alignSelf: "flex-start", flexShrink: 1, backgroundColor: TONES[tone].bg, borderRadius: 6, paddingHorizontal: space(2), paddingVertical: 2 }}>
      <Text style={{ fontSize: 12, fontWeight: "600", color: TONES[tone].fg }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

export function ListRow({ title, subtitle, right, rightHint, badge, leading, onPress }: { title: string; subtitle?: string | null; right?: string; rightHint?: ReactNode; badge?: ReactNode; leading?: ReactNode; onPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={!onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: space(3), padding: space(3), backgroundColor: pressed ? colors.muted : colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border })}
    >
      {leading}
      <View style={{ flex: 1, gap: space(1) }}>
        <Text style={{ fontSize: 15, fontWeight: "600", color: colors.foreground }} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.hint} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        {badge}
      </View>
      {(right || rightHint) && (
        <View style={{ alignItems: "flex-end", gap: space(1), maxWidth: "45%" }}>
          {right ? (
            <Text style={{ fontSize: 15, fontWeight: "700", color: colors.foreground, textAlign: "right" }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
              {right}
            </Text>
          ) : null}
          {typeof rightHint === "string" ? <Text style={[styles.hint, { textAlign: "right" }]}>{rightHint}</Text> : rightHint}
        </View>
      )}
      {onPress && <ChevronRight size={18} color={colors.mutedForeground} />}
    </Pressable>
  );
}

/** Pied et état vide d'une liste chargée au fil du défilement. */
export function ListState({ loading, error, empty, icon: Icon }: { loading: boolean; error: unknown; empty: string; icon: LucideIcon }) {
  if (error) return <ErrorBanner message={error instanceof ApiError ? error.message : "Chargement impossible."} />;
  if (loading) return <ActivityIndicator color={colors.primary} size="large" style={{ marginTop: space(10) }} />;
  return (
    <View style={{ alignItems: "center", gap: space(2), paddingVertical: space(12) }}>
      <Icon size={32} color={colors.mutedForeground} />
      <Text style={[styles.muted, { textAlign: "center" }]}>{empty}</Text>
    </View>
  );
}

/**
 * Montant ou nombre (« 12 500 000 GNF », « − 5 000 GNF », « 18 % ») : ses espaces sont insécables,
 * il ne peut pas passer à la ligne ; il reste donc sur une ligne et rétrécit s'il manque de place.
 */
const AMOUNT = /^[−+-]?\s?\d[\d\u00a0\u202f\s.,]*(\u00a0?[A-Z]{3}|\s?%)?$/;

/** Ligne « libellé : valeur » des fiches. */
export function InfoRow({ label, value, strong, danger }: { label: string; value: ReactNode; strong?: boolean; danger?: boolean }) {
  const amount = typeof value === "string" && AMOUNT.test(value);
  return (
    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space(3), paddingVertical: space(1.5) }}>
      <Text style={[styles.muted, { flexShrink: amount ? 0 : 1 }]}>{label}</Text>
      {typeof value === "string" ? (
        <Text
          style={{ fontSize: strong ? 16 : 14, flexShrink: 1, textAlign: "right", color: danger ? colors.destructive : colors.foreground, fontWeight: strong ? "700" : "400" }}
          {...(amount ? { numberOfLines: 1, adjustsFontSizeToFit: true, minimumFontScale: 0.6 } : {})}
        >
          {value}
        </Text>
      ) : (
        value
      )}
    </View>
  );
}

export function SectionTitle({ children }: { children: ReactNode }) {
  return <Text style={{ fontSize: 16, fontWeight: "600", color: colors.foreground }}>{children}</Text>;
}
