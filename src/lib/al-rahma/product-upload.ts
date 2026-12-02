/** Browser-side preparation for product packshot uploads. */

export const PRODUCT_UPLOAD_MAX_EDGE = 1600;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("تعذر قراءة الصورة."));
    reader.onerror = () => reject(new Error("تعذر قراءة الصورة."));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("تعذر فتح الصورة."));
    image.src = src;
  });
}

export async function prepareProductUpload(file: File): Promise<File> {
  if (!file.type.startsWith("image/")) throw new Error("اختر ملف صورة صالحًا.");
  if (!file.size) throw new Error("ملف الصورة فارغ.");
  if (file.size > 8 * 1024 * 1024) throw new Error("الصورة أكبر من 8 ميجابايت. اختر صورة أصغر.");

  const src = await readFileAsDataUrl(file);
  const image = await loadImage(src);
  const width = image.naturalWidth || image.width;
  const height = image.naturalHeight || image.height;
  if (!width || !height) throw new Error("أبعاد الصورة غير صالحة.");

  const scale = Math.min(1, PRODUCT_UPLOAD_MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("المتصفح لا يدعم معالجة الصور.");
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, canvas.width, canvas.height);

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((value) => value ? resolve(value) : reject(new Error("تعذر ضغط الصورة.")), "image/jpeg", 0.84);
  });
  const baseName = file.name.replace(/\.[^.]+$/, "") || "packshot";
  return new File([blob], `${baseName}.jpg`, { type: "image/jpeg" });
}
