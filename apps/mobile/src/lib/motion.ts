import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";
import { colors } from "@/lib/theme";

/**
 * Animations de l'application : transitions courtes entre les écrans, désactivées quand le téléphone
 * est réglé sur « Réduire les animations » / « Supprimer les animations » (accessibilité).
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = useState(false);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((value) => mounted && setReduce(value))
      .catch(() => undefined);
    const sub = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduce);
    return () => {
      mounted = false;
      sub.remove();
    };
  }, []);
  return reduce;
}

/** Réglages communs des piles d'écrans (liste → fiche) : en-tête aux couleurs de l'application, écran qui glisse depuis la droite. */
export function useStackOptions() {
  const reduce = useReduceMotion();
  return {
    headerTintColor: colors.primary,
    headerTitleStyle: { color: colors.foreground },
    contentStyle: { backgroundColor: colors.background },
    headerBackTitle: "Retour",
    animation: reduce ? ("none" as const) : ("slide_from_right" as const),
  };
}
