// Interactive form (AcroForm) helpers: detection and auto-fill from the local profile.
import type { PDFDocumentProxy } from "./pdf";
import type { Profile } from "./types";

interface FieldObject {
  id: string;
  type: string;
  editable?: boolean;
  hidden?: boolean;
}

export async function formFieldCount(doc: PDFDocumentProxy): Promise<number> {
  try {
    const fields = (await doc.getFieldObjects()) as Record<string, FieldObject[]> | null;
    if (!fields) return 0;
    return Object.values(fields).reduce((n, list) => n + list.filter((f) => f.type !== "signature").length, 0);
  } catch {
    return 0;
  }
}

const today = () => new Date().toLocaleDateString();

const RULES: Array<[RegExp, (p: Profile) => string]> = [
  [/first.?name|given.?name|forename/i, (p) => p.fullName.trim().split(/\s+/)[0] ?? ""],
  [/last.?name|surname|family.?name/i, (p) => p.fullName.trim().split(/\s+/).slice(1).join(" ")],
  [/e.?mail/i, (p) => p.email],
  [/phone|tel(ephone)?|mobile|cell/i, (p) => p.phone],
  [/company|organi[sz]ation|employer|business/i, (p) => p.company],
  [/zip|postal|post.?code/i, (p) => p.postalCode],
  [/city|town/i, (p) => p.city],
  [/country/i, (p) => p.country],
  [/address|street/i, (p) => p.address],
  [/date|today/i, () => today()],
  [/name/i, (p) => p.fullName],
];

export function profileValueFor(fieldName: string, profile: Profile): string {
  for (const [re, pick] of RULES) if (re.test(fieldName)) return pick(profile).trim();
  return "";
}

/**
 * Fills empty text fields whose names match profile data. Rendered fields are updated
 * in place; the rest pick up the stored value when their page is drawn.
 */
export async function autoFillForm(doc: PDFDocumentProxy, container: HTMLElement, profile: Profile): Promise<number> {
  const fields = (await doc.getFieldObjects()) as Record<string, FieldObject[]> | null;
  if (!fields) return 0;
  let filled = 0;
  for (const [name, list] of Object.entries(fields)) {
    const value = profileValueFor(name, profile);
    if (!value) continue;
    for (const f of list) {
      if (f.type !== "text" || f.editable === false || f.hidden) continue;
      const current = doc.annotationStorage.getValue(f.id, { value: "" }) as { value?: string };
      if (current?.value) continue;
      doc.annotationStorage.setValue(f.id, { value });
      const el = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-element-id="${f.id}"]`);
      if (el) {
        el.value = value;
        el.dispatchEvent(new Event("input", { bubbles: true }));
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      filled++;
    }
  }
  return filled;
}
