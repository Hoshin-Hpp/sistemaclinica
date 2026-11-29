// Copia os modelos de reconhecimento facial do pacote @vladmandic/face-api para public/,
// de onde o navegador os carrega. Roda sozinho depois do `npm install`.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const from = join("node_modules", "@vladmandic", "face-api", "model");
const to = join("public", "models", "face");
const models = ["tiny_face_detector_model", "face_landmark_68_model", "face_recognition_model"];

if (!existsSync(from)) {
  console.warn("face-api não instalado; modelos faciais não copiados.");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
for (const m of models) {
  for (const ext of ["-weights_manifest.json", ".bin"]) copyFileSync(join(from, m + ext), join(to, m + ext));
}
console.log(`Modelos faciais copiados para ${to}.`);
