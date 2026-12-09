import { X } from "@/components/icons";
import { useEffect, useRef, type ReactNode } from "react";
import { Animated, Easing, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { useReduceMotion } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";

const AnimatedSafeArea = Animated.createAnimatedComponent(SafeAreaView);
/** Départ du panneau : sous le bord de l'écran. */
const SLIDE_FROM = 600;

/**
 * Fenêtre qui monte du bas de l'écran (remise, quantité, choix du client…).
 * `scroll={false}` : le contenu gère lui-même le défilement (liste de résultats).
 */
export function Sheet({ visible, title, subtitle, onClose, children, scroll = true, full = false }: { visible: boolean; title: string; subtitle?: string; onClose: () => void; children: ReactNode; scroll?: boolean; full?: boolean }) {
  const reduceMotion = useReduceMotion();
  // Le fond s'assombrit en fondu (Modal) pendant que le panneau monte du bas de l'écran.
  const offset = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible || reduceMotion) return;
    offset.setValue(SLIDE_FROM);
    Animated.timing(offset, { toValue: 0, duration: 220, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [visible, reduceMotion, offset]);
  return (
    <Modal visible={visible} transparent animationType={reduceMotion ? "none" : "fade"} onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" }}>
        <Pressable style={{ flex: full ? 0 : 1, minHeight: full ? space(12) : 0 }} onPress={onClose} accessibilityLabel="Fermer" />
        <AnimatedSafeArea edges={["bottom"]} style={{ backgroundColor: colors.background, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, maxHeight: "92%", ...(full && { flex: 1 }), transform: [{ translateY: offset }] }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: space(3), padding: space(4), paddingBottom: space(2) }}>
            <View style={{ flex: 1, gap: space(1) }}>
              <Text style={{ fontSize: 18, fontWeight: "700", color: colors.foreground }}>{title}</Text>
              {subtitle ? <Text style={{ fontSize: 14, color: colors.mutedForeground }}>{subtitle}</Text> : null}
            </View>
            <Pressable onPress={onClose} accessibilityLabel="Fermer" hitSlop={8} style={{ padding: space(1) }}>
              <X size={22} color={colors.mutedForeground} />
            </Pressable>
          </View>
          {scroll ? (
            <ScrollView contentContainerStyle={{ padding: space(4), paddingTop: space(2), gap: space(4) }} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>
          ) : (
            <View style={{ flex: 1, padding: space(4), paddingTop: space(2), gap: space(3) }}>{children}</View>
          )}
        </AnimatedSafeArea>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** Bascule à deux choix (« En % / En GNF », « Comptant / À crédit »). */
export function Segmented<K extends string>({ value, onChange, options }: { value: K; onChange: (v: K) => void; options: [K, string][] }) {
  return (
    <View style={{ flexDirection: "row", backgroundColor: colors.muted, borderRadius: radius.sm, padding: 3 }}>
      {options.map(([key, label]) => {
        const active = key === value;
        return (
          <Pressable
            key={key}
            onPress={() => onChange(key)}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            style={{ flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: radius.sm - 2, backgroundColor: active ? colors.card : "transparent" }}
          >
            <Text style={{ fontSize: 14, fontWeight: "600", color: active ? colors.primary : colors.mutedForeground }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
