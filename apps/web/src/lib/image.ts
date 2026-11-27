/**
 * Réduit une image dans le navigateur avant l'envoi (largeur et hauteur ≤ maxSize, format WebP) :
 * une photo de téléphone de 4 Mo devient ~50 Ko, rapide à envoyer et à afficher.
 */
export async function resizeImage(file: File, maxSize = 800, quality = 0.82): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new Error("Choisissez une image (PNG, JPEG ou WebP).");
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Cette image ne peut pas être lue. Essayez un fichier PNG ou JPEG.");
  });
  const scale = Math.min(1, maxSize / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Votre navigateur ne permet pas de traiter l'image.");
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
  if (!blob) throw new Error("Conversion de l'image impossible.");
  return blob;
}
