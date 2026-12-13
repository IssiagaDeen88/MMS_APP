import type { ComponentPropsWithRef } from "react";
import { Text as RNText, TextInput as RNTextInput, StyleSheet, type StyleProp, type TextStyle } from "react-native";

/**
 * Texte de l'application : il suit la taille de police choisie dans le téléphone, mais au plus 1,15 fois
 * la taille normale, pour que les écrans restent lisibles sans que les textes débordent.
 * Toujours importer Text et TextInput d'ici, jamais directement de react-native.
 */
export const MAX_FONT_SCALE = 1.15;

/**
 * Coefficient appliqué à toutes les tailles de texte écrites dans les écrans (fontSize et lineHeight) :
 * les proportions sont gardées (un titre reste plus grand que le texte courant). Changer ce seul nombre
 * pour agrandir ou réduire tout le texte de l'application. Un texte sans taille indiquée n'est pas
 * modifié : il hérite de celle du texte qui le contient.
 */
export const FONT_SCALE = 0.9;

function scaled(style: StyleProp<TextStyle>): StyleProp<TextStyle> {
  const flat = StyleSheet.flatten(style);
  if (!flat || (flat.fontSize === undefined && flat.lineHeight === undefined)) return style;
  return {
    ...flat,
    ...(flat.fontSize !== undefined && { fontSize: flat.fontSize * FONT_SCALE }),
    ...(flat.lineHeight !== undefined && { lineHeight: flat.lineHeight * FONT_SCALE }),
  };
}

export function Text({ style, ...props }: ComponentPropsWithRef<typeof RNText>) {
  return <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} style={scaled(style)} {...props} />;
}

export function TextInput({ style, ...props }: ComponentPropsWithRef<typeof RNTextInput>) {
  return <RNTextInput maxFontSizeMultiplier={MAX_FONT_SCALE} style={scaled(style)} {...props} />;
}
