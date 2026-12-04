import "server-only";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { formatCnpj, formatCpf } from "./br";
import { METHOD_LABELS, type Method } from "./payment-validation";
import { cents, money } from "./cash";

export type ReceiptData = {
  number: number;
  createdAt: Date;
  clinic: { name: string; legalName: string | null; cnpj: string | null; address: string | null; phone: string | null };
  client: { name: string; cpf: string | null };
  description: string;
  gross: number;
  discount: number;
  total: number;
  parts: { method: string; amount: number; installments: number; received: number | null }[];
  receivedBy: string | null;
  canceled: boolean;
};

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/** Recibo em PDF (RF-PAG-05), tamanho A5, com as fontes padrão do PDF (aceitam acentos do português). */
export async function receiptPdf(r: ReceiptData): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Recibo ${r.number} - ${r.clinic.name}`);
  const page = pdf.addPage([420, 595]);
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const ink = rgb(0.12, 0.12, 0.14);
  const soft = rgb(0.42, 0.42, 0.46);
  let y = 555;
  const left = 36;
  const right = 384;
  const text = (t: string, opts: { size?: number; f?: typeof font; color?: typeof ink; x?: number; align?: "right" } = {}) => {
    const size = opts.size ?? 10;
    const f = opts.f ?? font;
    const x = opts.align === "right" ? right - f.widthOfTextAtSize(t, size) : (opts.x ?? left);
    page.drawText(t, { x, y, size, font: f, color: opts.color ?? ink });
  };
  const line = () => {
    page.drawLine({ start: { x: left, y: y + 4 }, end: { x: right, y: y + 4 }, thickness: 0.5, color: rgb(0.85, 0.85, 0.88) });
  };

  text(r.clinic.name, { size: 15, f: bold });
  y -= 15;
  const ids = [r.clinic.legalName && r.clinic.legalName !== r.clinic.name ? r.clinic.legalName : null, r.clinic.cnpj ? `CNPJ ${formatCnpj(r.clinic.cnpj)}` : null].filter(Boolean).join(" · ");
  if (ids) {
    text(ids, { size: 8, color: soft });
    y -= 11;
  }
  if (r.clinic.address || r.clinic.phone) {
    text([r.clinic.address, r.clinic.phone].filter(Boolean).join(" · ").slice(0, 95), { size: 8, color: soft });
    y -= 11;
  }
  y -= 18;
  text(`RECIBO Nº ${String(r.number).padStart(6, "0")}`, { size: 12, f: bold });
  text(when.format(r.createdAt), { size: 9, color: soft, align: "right" });
  y -= 10;
  line();
  y -= 16;
  if (r.canceled) {
    text("RECIBO CANCELADO", { size: 12, f: bold, color: rgb(0.7, 0.1, 0.1) });
    y -= 20;
  }
  text("Recebemos de", { size: 9, color: soft });
  y -= 13;
  text(`${r.client.name}${r.client.cpf ? `, CPF ${formatCpf(r.client.cpf)}` : ""}`.slice(0, 80), { size: 11, f: bold });
  y -= 18;
  text("a importância de", { size: 9, color: soft });
  y -= 15;
  text(money(cents(r.total)), { size: 16, f: bold });
  y -= 18;
  text("referente a", { size: 9, color: soft });
  y -= 13;
  for (const chunk of r.description.match(/.{1,70}(\s|$)/g) ?? [r.description]) {
    text(chunk.trim(), { size: 10 });
    y -= 13;
  }
  y -= 8;
  line();
  y -= 14;
  const row = (label: string, value: string, b = false) => {
    text(label, { size: 10, f: b ? bold : font });
    text(value, { size: 10, f: b ? bold : font, align: "right" });
    y -= 15;
  };
  if (r.discount > 0) {
    row("Valor", money(cents(r.gross)));
    row("Desconto", `- ${money(cents(r.discount))}`);
  }
  row("Total", money(cents(r.total)), true);
  y -= 6;
  text("Forma de pagamento", { size: 9, color: soft });
  y -= 14;
  for (const p of r.parts) {
    const label = `${METHOD_LABELS[p.method as Method] ?? p.method}${p.method === "CREDIT" && p.installments > 1 ? ` em ${p.installments}x` : ""}`;
    row(label, money(cents(p.amount)));
    if (p.method === "CASH" && p.received && p.received > p.amount) {
      text(`Entregue ${money(cents(p.received))}, troco ${money(cents(p.received - p.amount))}`, { size: 8, color: soft });
      y -= 13;
    }
  }
  y -= 30;
  page.drawLine({ start: { x: 120, y }, end: { x: 300, y }, thickness: 0.5, color: soft });
  y -= 12;
  const sig = r.receivedBy ? `${r.receivedBy} · ${r.clinic.name}` : r.clinic.name;
  page.drawText(sig, { x: 210 - font.widthOfTextAtSize(sig, 9) / 2, y, size: 9, font, color: soft });
  page.drawText("Documento gerado pelo sistema da clínica. Não substitui nota fiscal.", { x: left, y: 30, size: 7, font, color: soft });
  return pdf.save();
}
