import type { ComponentPropsWithRef } from "react";
import { Text as RNText, TextInput as RNTextInput } from "react-native";

/**
 * Texte de l'application : il suit la taille de police choisie dans le téléphone, mais au plus 1,3 fois
 * la taille normale, pour que les écrans restent lisibles sans que les textes débordent.
 * Toujours importer Text et TextInput d'ici, jamais directement de react-native.
 */
export const MAX_FONT_SCALE = 1.3;

export function Text(props: ComponentPropsWithRef<typeof RNText>) {
  return <RNText maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} />;
}

export function TextInput(props: ComponentPropsWithRef<typeof RNTextInput>) {
  return <RNTextInput maxFontSizeMultiplier={MAX_FONT_SCALE} {...props} />;
}
