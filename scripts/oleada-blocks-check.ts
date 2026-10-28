import assert from "node:assert/strict";
import config from "../flexicms.config";
import { validateConfig } from "@flexicms/core/flexi/config-helpers";
import { sanitizeFields } from "@flexicms/core/flexi/client-field";
import { buildPatch } from "@flexicms/core/casting";
import { defaultValidateType, validateFieldsData } from "@flexicms/core/validation";
import { toNestedFieldMeta } from "@flexicms/core/admin/form-meta";
import { resolveBlocks, globalBlocks } from "@flexicms/core/flexi/blocks";
import { flattenContainerFields } from "@flexicms/core/layout";
import {
  collectErrors,
  formatDraftValue,
  serializeDraftValue,
} from "@flexicms/core/admin/field-form";

const posts = config.collections.find((c) => c.slug === "posts");
assert.ok(posts, "colección posts existe");
const layout = flattenContainerFields(posts.fields).find((f) => f.name === "layout") as any;
assert.ok(layout, "campo layout existe");
assert.equal(layout.type, "blocks");
assert.deepEqual(layout.labels, { singular: "Bloque", plural: "Bloques" });
assert.equal(layout.minRows, 1);
assert.equal(layout.maxRows, 8);

const pages = config.collections.find((c) => c.slug === "pages");
assert.ok(pages, "colección pages existe");
const sections = flattenContainerFields(pages.fields).find((f) => f.name === "sections") as any;
assert.ok(sections, "campo sections existe");
assert.equal(sections.type, "blocks");
assert.deepEqual(sections.blockReferences, ["richContent", "imageBlock"]);

// 1. config válida: blocks locales + blockReferences globales
const errors = validateConfig(config);
assert.deepEqual(errors, [], `validateConfig sin errores: ${errors.join("; ")}`);

// 2. registro global de bloques resuelve blockReferences
const global = globalBlocks(config);
assert.deepEqual(global.map((b) => b.slug), ["richContent", "imageBlock"]);
assert.deepEqual(
  resolveBlocks(sections).map((b) => b.slug),
  ["richContent", "imageBlock"],
  "resolveBlocks resuelve desde el registro global",
);
assert.deepEqual(
  resolveBlocks(layout).map((b) => b.slug),
  ["quote", "cta"],
  "resolveBlocks usa blocks locales cuando existen",
);
const quote = resolveBlocks(layout).find((b) => b.slug === "quote");
assert.equal(quote?.admin?.disableBlockName, true);
assert.equal(quote?.admin?.group, "Contenido");

// 3. sanitize recursivo de bloques (client meta)
const sanitized = sanitizeFields(posts.fields);
const sLayout = flattenContainerFields(sanitizeFields(posts.fields)).find((f) => f.name === "layout") as any;
assert.equal(sLayout.type, "blocks");
assert.equal(sLayout.minRows, 1);
assert.equal(
  sLayout.blocks.map((b: any) => b.slug).join(","),
  "quote,cta",
);
assert.equal(sLayout.blocks.find((b: any) => b.slug === "quote").admin.disableBlockName, true);
assert.equal(
  sLayout.blocks.find((b: any) => b.slug === "cta").fields.find((f: any) => f.name === "button_label").defaultValue,
  "Más info",
  "sanitize aplica defaults recursivos dentro del bloque",
);

// 4. toNestedFieldMeta resuelve bloques (locals y por blockReferences) + filterOptions
const metaLayout = await toNestedFieldMeta(sLayout);
assert.equal(metaLayout.type, "blocks");
assert.equal(metaLayout.blocks?.length, 2);
assert.equal(metaLayout.blocks?.find((b) => b.slug === "quote")?.label, "Cita");

const sSections = flattenContainerFields(sanitizeFields(pages.fields)).find((f) => f.name === "sections") as any;
const metaSections = await toNestedFieldMeta(sSections);
assert.deepEqual(metaSections.blockReferences, ["richContent", "imageBlock"]);
assert.equal(metaSections.blocks?.length, 2, "blockReferences resueltos a bloques");
assert.ok(metaSections.filterOptions, "filterOptions se serializa al cliente");
assert.equal(metaLayout.initCollapsed, true);
assert.equal(metaLayout.isSortable, true);

// 5. castField server: filtra `_key`/extra, preserva blockType/blockName
const patch = buildPatch(posts, {
  layout: [
    {
      blockType: "quote",
      blockName: "Cita 1",
      text: "Hola",
      author: "A",
      _key: "k1",
      extra: "zzz",
    },
    {
      blockType: "cta",
      title: "Compra",
      button_label: "Ir",
      url: "https://x",
      _key: "k2",
    },
  ],
});
assert.deepEqual(patch.layout, [
  { blockType: "quote", blockName: "Cita 1", text: "Hola", author: "A" },
  { blockType: "cta", title: "Compra", button_label: "Ir", url: "https://x" },
], "castField filtra _key/extra y conserva blockType/blockName");

// 5b. blockType desconocido: conserva solo blockType/blockName para que valide
const patchBad = buildPatch(posts, { layout: [{ blockType: "zzz", text: "x" }] });
assert.deepEqual(patchBad.layout, [{ blockType: "zzz" }], "bloque desconocido queda sin cast");

// 6. validación default: minRows, maxRows, blockType no permitido
assert.equal(defaultValidateType(layout, []), "El campo Layout debe tener al menos 1 bloques");
assert.equal(defaultValidateType(layout, [{ blockType: "quote", text: "x" }]), true);
assert.equal(
  defaultValidateType({ ...layout, minRows: undefined, maxRows: 2 }, [
    { blockType: "quote" },
    { blockType: "cta" },
    { blockType: "quote" },
  ]),
  "El campo Layout no puede superar 2 bloques",
);
assert.equal(
  defaultValidateType({ ...layout, minRows: undefined, maxRows: undefined }, [
    { blockType: "nope" },
  ]),
  "El campo Layout contiene un bloque con blockType 'nope' no permitido",
);

// 7. validación anidada por bloque: text requerido en layout.0
const errs = validateFieldsData(
  sanitized,
  { title: "T", slug: "t", layout: [{ blockType: "quote", text: "" }] },
  { data: {}, operation: "create" },
);
const blockErr = errs.find(
  (e: any) => String(e.field).startsWith("layout.0") && String(e.field).includes("text"),
);
assert.ok(blockErr, `debe validar campos del bloque por path: ${JSON.stringify(errs)}`);

// 7b. filterOptions en servidor: compact=true restringe a imageBlock
const pagesSanitized = sanitizeFields(pages.fields);
const compactDoc = { title: "P", slug: "p", compact: true, sections: [{ blockType: "richContent", content: "x" }] };
const compactErrs = validateFieldsData(
  pagesSanitized,
  compactDoc,
  { data: compactDoc, operation: "create" },
);
assert.ok(
  compactErrs.some((e: any) => String(e.field) === "sections"),
  `filterOptions debe fallar en compact: ${JSON.stringify(compactErrs)}`,
);
const relaxedDoc = { title: "P", slug: "p", compact: false, sections: [{ blockType: "richContent", content: "x" }] };
const relaxedErrs = validateFieldsData(
  pagesSanitized,
  relaxedDoc,
  { data: relaxedDoc, operation: "create" },
);
assert.ok(!relaxedErrs.length, `filterOptions true permite cualquier bloque: ${JSON.stringify(relaxedErrs)}`);

// 8. formatDraftValue / serializeDraftValue round-trip (cliente)
const fmt = {
  stringify: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
  resolveDefault: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
};
const draft = formatDraftValue(
  metaLayout,
  [
    {
      blockType: "quote",
      blockName: "Cita 1",
      text: "Hola",
      author: "A",
      _key: "pre",
    },
    { blockType: "cta", title: "Compra", _key: "pre2" },
  ],
  "edit",
  fmt,
  false,
) as any[];
assert.equal(draft.length, 2);
assert.equal(typeof draft[0]._key, "string", "draft añade _key estable");
assert.equal(draft[0].blockType, "quote");
assert.ok(!("blockName" in draft[0]), "disableBlockName omite blockName en el draft");
const serialized = serializeDraftValue(metaLayout, draft) as any[];
assert.ok(!("_key" in serialized[0]), "serialize elimina _key");
assert.deepEqual(serialized[0], { blockType: "quote", text: "Hola", author: "A" });
assert.equal(serialized[1].blockType, "cta");
assert.equal(serialized[1].button_label, "", "defaultValue de bloque en el draft");

// 9. collectErrors por path (cliente submit): layout.0.text
const badDraft = formatDraftValue(
  metaLayout,
  [{ blockType: "quote", text: "", _key: "p" }],
  "edit",
  fmt,
  false,
) as any[];
const clientErrors = collectErrors(
  [metaLayout],
  { layout: badDraft },
  { mode: "edit", root: { layout: badDraft }, event: "submit" },
);
assert.ok(clientErrors["layout.0.text"], `error con path layout.0.text: ${JSON.stringify(clientErrors)}`);

// 9b. filterOptions en cliente: serializado se rehidrata en submit
const draftSections = formatDraftValue(
  metaSections,
  [{ blockType: "richContent", content: "x", _key: "p" }],
  "edit",
  fmt,
  false,
) as any[];
const clientFilterErrors = collectErrors(
  [metaSections],
  { compact: true, sections: draftSections },
  { mode: "edit", root: { compact: true, sections: draftSections }, event: "submit" },
);
assert.ok(
  clientFilterErrors["sections"],
  `filterOptions debe fallar en cliente: ${JSON.stringify(clientFilterErrors)}`,
);
const clientFilterOk = collectErrors(
  [metaSections],
  { compact: false, sections: draftSections },
  { mode: "edit", root: { compact: false, sections: draftSections }, event: "submit" },
);
assert.ok(!clientFilterOk["sections"], "filterOptions true no debe fallar");

console.log("OK: oleada blocks asserts pasan");