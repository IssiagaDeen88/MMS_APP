import { CameraView, useCameraPermissions } from "expo-camera";
import { X } from "@/components/icons";
import { useRef } from "react";
import { Modal, Pressable, View } from "react-native";
import { Text } from "@/components/text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Button, styles } from "@/components/ui";
import { useReduceMotion } from "@/lib/motion";
import { colors, radius, space } from "@/lib/theme";

/**
 * Lecture d'un code-barres par la caméra du téléphone (EAN-13, EAN-8, UPC, Code 128, Code 39, QR).
 * Le premier code lu est renvoyé puis la fenêtre se ferme.
 */
export function BarcodeScanner({ visible, onClose, onScanned }: { visible: boolean; onClose: () => void; onScanned: (code: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const reduceMotion = useReduceMotion();
  const done = useRef(false);

  return (
    <Modal visible={visible} animationType={reduceMotion ? "none" : "slide"} onRequestClose={onClose} onShow={() => {
        done.current = false;
      }}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#000" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: space(4) }}>
          <Text style={{ color: "#fff", fontSize: 18, fontWeight: "600" }}>Scanner un code-barres</Text>
          <Pressable onPress={onClose} accessibilityLabel="Fermer" style={{ padding: space(2) }}>
            <X size={26} color="#fff" />
          </Pressable>
        </View>
        {!permission ? null : !permission.granted ? (
          <View style={[styles.content, { flex: 1, justifyContent: "center" }]}>
            <Text style={{ color: "#fff", fontSize: 16, textAlign: "center" }}>
              L'application a besoin de la caméra pour lire les codes-barres. Elle ne prend aucune photo.
            </Text>
            {permission.canAskAgain ? (
              <Button label="Autoriser la caméra" onPress={() => void requestPermission()} />
            ) : (
              <Text style={{ color: "#ccc", textAlign: "center" }}>Autorisez la caméra pour Expo Go dans les réglages du téléphone, puis réessayez.</Text>
            )}
          </View>
        ) : (
          <View style={{ flex: 1 }}>
            <CameraView
              style={{ flex: 1 }}
              facing="back"
              barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e", "code128", "code39", "qr"] }}
              onBarcodeScanned={({ data }) => {
                if (done.current || !data) return;
                done.current = true;
                onScanned(data.trim());
              }}
            />
            {/* Cadre de visée */}
            <View pointerEvents="none" style={{ position: "absolute", top: 0, bottom: 0, left: 0, right: 0, alignItems: "center", justifyContent: "center" }}>
              <View style={{ width: "80%", height: 160, borderWidth: 3, borderColor: colors.primary, borderRadius: radius.lg }} />
              <Text style={{ color: "#fff", marginTop: space(4), fontSize: 15 }}>Placez le code-barres dans le cadre</Text>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}
