import type { LucideIcon } from "lucide-react-native";
import { forwardRef, type ReactNode } from "react";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type TextInputInstance, type TextInputProps, type ViewStyle } from "react-native";
import { Text, TextInput } from "@/components/text";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import { colors, radius, space } from "@/lib/theme";

/** Composants de base de l'application mobile (identité MMS). */

export function Screen({ children, scroll = true, edges = ["top"], style }: { children: ReactNode; scroll?: boolean; edges?: Edge[]; style?: ViewStyle }) {
  return (
    <SafeAreaView edges={edges} style={styles.screen}>
      {scroll ? (
        <ScrollView contentContainerStyle={[styles.content, style]} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      ) : (
        <View style={[styles.content, { flex: 1 }, style]}>{children}</View>
      )}
    </SafeAreaView>
  );
}

/** Titre d'une fiche (nom d'un produit, d'un client…) : rétrécit si le nom est long, 2 lignes au plus. */
export function DetailTitle({ children }: { children: ReactNode }) {
  return (
    <Text style={[styles.title, { fontSize: 22 }]} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>
      {children}
    </Text>
  );
}

export function Title({ children, subtitle }: { children: ReactNode; subtitle?: ReactNode }) {
  return (
    <View style={{ gap: space(1) }}>
      <Text style={styles.title}>{children}</Text>
      {subtitle ? <Text style={styles.muted}>{subtitle}</Text> : null}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

type ButtonVariant = "primary" | "outline" | "ghost" | "danger";

export function Button({
  label,
  onPress,
  variant = "primary",
  loading,
  disabled,
  icon: Icon,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  icon?: LucideIcon;
}) {
  const inactive = disabled || loading;
  const fg = variant === "primary" ? colors.primaryForeground : variant === "danger" ? colors.destructive : colors.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      onPress={onPress}
      disabled={inactive}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && { backgroundColor: pressed ? colors.primaryPressed : colors.primary },
        variant === "outline" && { borderWidth: 1, borderColor: colors.border, backgroundColor: pressed ? colors.muted : colors.card },
        variant === "ghost" && { backgroundColor: pressed ? colors.muted : "transparent" },
        variant === "danger" && { borderWidth: 1, borderColor: colors.destructive, backgroundColor: pressed ? colors.destructiveSoft : colors.card },
        inactive && { opacity: 0.6 },
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : Icon ? <Icon size={18} color={fg} /> : null}
      <Text style={[styles.buttonText, { color: fg }]} numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

export const Field = forwardRef<TextInputInstance, TextInputProps & { label: string; error?: string | null; hint?: string }>(function Field({ label, error, hint, style, ...props }, ref) {
  return (
    <View style={{ gap: space(1.5) }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        ref={ref}
        placeholderTextColor={colors.mutedForeground}
        style={[styles.input, !!error && { borderColor: colors.destructive }, style]}
        {...props}
      />
      {error ? <Text style={styles.error}>{error}</Text> : hint ? <Text style={styles.hint}>{hint}</Text> : null}
    </View>
  );
});

export function ErrorBanner({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={{ color: colors.destructive, fontSize: 14 }}>{message}</Text>
    </View>
  );
}

/** Écran prévu à une étape suivante du développement mobile. */
export function ComingSoon({ title, icon: Icon, text }: { title: string; icon: LucideIcon; text: string }) {
  return (
    <Screen>
      <Title>{title}</Title>
      <Card style={{ alignItems: "center", gap: space(3), paddingVertical: space(10) }}>
        <View style={styles.iconBubble}>
          <Icon size={28} color={colors.primary} />
        </View>
        <Text style={[styles.muted, { textAlign: "center" }]}>{text}</Text>
      </Card>
    </Screen>
  );
}

export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { padding: space(4), gap: space(4) },
  title: { fontSize: 24, fontWeight: "700", color: colors.foreground },
  muted: { fontSize: 14, color: colors.mutedForeground },
  card: { backgroundColor: colors.card, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space(4) },
  button: { minHeight: 48, borderRadius: radius.sm, paddingHorizontal: space(3), paddingVertical: space(2), flexDirection: "row", alignItems: "center", justifyContent: "center", gap: space(2) },
  buttonText: { fontSize: 16, fontWeight: "600", flexShrink: 1, textAlign: "center" },
  label: { fontSize: 14, fontWeight: "600", color: colors.foreground },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radius.sm, backgroundColor: colors.card, paddingHorizontal: space(3), fontSize: 16, color: colors.foreground },
  error: { fontSize: 13, color: colors.destructive },
  hint: { fontSize: 13, color: colors.mutedForeground },
  banner: { backgroundColor: colors.destructiveSoft, borderColor: colors.destructive, borderWidth: 1, borderRadius: radius.sm, padding: space(3) },
  iconBubble: { backgroundColor: colors.secondary, borderRadius: 999, padding: space(4) },
});
