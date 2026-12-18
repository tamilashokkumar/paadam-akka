// Safe client-side compression for camera photos & bounded PDF encoding
const MAX_PDF_BYTES = 9.5 * 1024 * 1024; // ~12.6 MB base64, safely under Worker 14 MB cap
const MAX_IMAGE_DIM = 1280;
const JPEG_QUALITY = 0.78;

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function compressImageFile(file) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_IMAGE_DIM / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();

  const dataUrl = canvas.toDataURL("image/jpeg", JPEG_QUALITY);
  const base64 = dataUrl.split(",")[1];
  return {
    name: file.name || "page-photo.jpg",
    mimeType: "image/jpeg",
    base64,
    previewUrl: dataUrl,
    sizeBytes: Math.round((base64.length * 3) / 4),
  };
}

export async function readChapterFile(file) {
  if (file.type === "application/pdf") {
    if (file.size > MAX_PDF_BYTES) {
      throw new Error(
        `Indha PDF romba perusaa irukku (${formatBytes(file.size)}). Single chapter PDF under 9.5 MB upload pannunga, illa page photo edukkalaam.`,
      );
    }
    const buffer = await file.arrayBuffer();
    const base64 = arrayBufferToBase64(buffer);
    return {
      name: file.name,
      mimeType: "application/pdf",
      base64,
      sizeBytes: file.size,
    };
  }
  if (file.type.startsWith("image/")) {
    return compressImageFile(file);
  }
  throw new Error("PDF illa image (JPG/PNG) mattum upload pannunga ma.");
}
