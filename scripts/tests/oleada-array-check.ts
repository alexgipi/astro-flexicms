import assert from "node:assert/strict";
import config from "../../flexicms.config";
import { validateConfig } from "@flexicms/core/flexi/config-helpers";
import { sanitizeFields } from "@flexicms/core/flexi/client-field";
import { buildPatch } from "@flexicms/core/casting";
import { defaultValidateType, validateFieldsData } from "@flexicms/core/validation";
import { toNestedFieldMeta } from "@flexicms/core/admin/form-meta";
import { flattenContainerFields } from "@flexicms/core/layout";
import {
  collectErrors,
  formatDraftValue,
  serializeDraftValue,
} from "@flexicms/core/admin/field-form";

const posts = config.collections.find((c) => c.slug === "posts");
assert.ok(posts, "colección posts existe");
const gallery = flattenContainerFields(posts.fields).find((f) => f.name === "gallery") as any;
assert.ok(gallery, "campo gallery existe");
assert.equal(gallery.type, "array");

// 1. config válida con el array
const errors = validateConfig(config);
assert.deepEqual(errors, [], `validateConfig sin errores: ${errors.join("; ")}`);

// 2. sanitize recursivo + toNestedFieldMeta
const sanitized = sanitizeFields(posts.fields);
const g = flattenContainerFields(sanitizeFields(posts.fields)).find((f) => f.name === "gallery") as any;
assert.equal(g.type, "array");
assert.deepEqual(g.labels, { singular: "Imagen", plural: "Imágenes" });
assert.equal(g.minRows, 1);
assert.equal(g.maxRows, 5);
assert.deepEqual(
  g.fields.map((f: any) => f.name),
  ["url", "alt", "caption"],
);
assert.equal(g.fields.find((f: any) => f.name === "url").required, true);

const meta = await toNestedFieldMeta(g);
assert.equal(meta.type, "array");
assert.equal(meta.minRows, 1);
assert.equal(meta.isSortable, true);
assert.equal(meta.addRowLabel, "Añadir imagen");
assert.equal(meta.rowLabel, "alt");
assert.equal(meta.fields?.length, 3);

// 3. castField server: filtra `_key`/props extra, mantiene solo declaradas
const patch = buildPatch(posts, {
  gallery: [{ url: "/a.jpg", alt: "A", _key: "k1", extra: "zzz" }],
});
assert.deepEqual(patch.gallery, [{ url: "/a.jpg", alt: "A" }], "castField filtra _key/extra");
assert.deepEqual(buildPatch(posts, { gallery: [] }).gallery, [], "array vacío");

// 4. validación default por tipo: minRows/maxRows
assert.equal(defaultValidateType(gallery, []), "El campo Galería debe tener al menos 1 filas");
assert.equal(defaultValidateType(gallery, [{ url: "x" }]), true);
const six = Array.from({ length: 6 }, (_, i) => ({ url: String(i) }));
assert.equal(
  defaultValidateType({ ...gallery, minRows: undefined, maxRows: 5 }, six),
  "El campo Galería no puede superar 5 filas",
);

// 5. validación anidada por fila: url requerida en la fila 0
const errs2 = validateFieldsData(
  sanitized,
  { title: "T", slug: "t", gallery: [{ url: "" }] },
  { data: {}, operation: "create" },
);
const rowUrl = errs2.find(
  (e: any) => String(e.field).startsWith("gallery") && String(e.field).includes("url"),
);
assert.ok(rowUrl, `debe validar url requerida dentro de la fila: ${JSON.stringify(errs2)}`);

// 6. formatDraftValue / serializeDraftValue round-trip (cliente)
const fmt = {
  stringify: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
  resolveDefault: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
};
const draft = formatDraftValue(
  meta,
  [{ url: "/a.jpg", alt: "A", _key: "pre" }],
  "edit",
  fmt,
  false,
) as any[];
assert.equal(draft.length, 1);
assert.equal(typeof draft[0]._key, "string", "draft añade _key estable");
assert.equal(draft[0].url, "/a.jpg");
const serialized = serializeDraftValue(meta, draft) as any[];
assert.ok(!("_key" in serialized[0]), "serialize elimina _key");
assert.deepEqual(serialized[0], { url: "/a.jpg", alt: "A", caption: "" });

// 7. collectErrors por path (cliente, modo submit): gallery.0.url
const badDraft = formatDraftValue(
  meta,
  [{ url: "", alt: "ok", _key: "p" }],
  "edit",
  fmt,
  false,
) as any[];
const clientErrors = collectErrors(
  [meta],
  { gallery: badDraft },
  { mode: "edit", root: { gallery: badDraft }, event: "submit" },
);
assert.ok(clientErrors["gallery.0.url"], `error con path gallery.0.url: ${JSON.stringify(clientErrors)}`);
assert.ok(!clientErrors["gallery.0.alt"], "alt vacío y opcional no falla");

// 7b. minRows por path: array por debajo del mínimo falla en 'gallery'
const emptyGalleryErrors = collectErrors(
  [{ ...meta, minRows: 1 }],
  { gallery: [] },
  { mode: "edit", root: { gallery: [] }, event: "submit" },
);
assert.ok(emptyGalleryErrors["gallery"], `minRows debe fallar en 'gallery': ${JSON.stringify(emptyGalleryErrors)}`);

console.log("OK: oleada array asserts pasan");