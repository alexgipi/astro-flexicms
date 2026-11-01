import assert from "node:assert/strict";
import config from "../../flexicms.config";
import { validateConfig } from "@flexicms/core/flexi/config-helpers";
import { sanitizeFields } from "@flexicms/core/flexi/client-field";
import { buildPatch, emptyValue } from "@flexicms/core/casting";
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
const address = flattenContainerFields(posts.fields).find((f) => f.name === "address") as any;
assert.ok(address, "campo address existe");
assert.equal(address.type, "group");

// 1. config válida con el group
const errors = validateConfig(config);
assert.deepEqual(errors, [], `validateConfig sin errores: ${errors.join("; ")}`);

// 2. sanitize recursivo + toNestedFieldMeta (fields/required anidado)
const sanitized = sanitizeFields(posts.fields);
const g = flattenContainerFields(sanitizeFields(posts.fields)).find((f) => f.name === "address") as any;
assert.equal(g.type, "group");
assert.deepEqual(
  g.fields.map((f: any) => f.name),
  ["street", "city", "zip"],
);
assert.equal(g.fields.find((f: any) => f.name === "city").required, true);

const meta = await toNestedFieldMeta(g);
assert.equal(meta.type, "group");
assert.equal(meta.fields?.length, 3);

// 3. castField server: filtra `_key`/props extra, mantiene solo declaradas
const patch = buildPatch(posts, {
  address: { street: "Av 1", city: "Madrid", zip: "28001", _key: "k1", extra: "zzz" },
});
assert.deepEqual(patch.address, { street: "Av 1", city: "Madrid", zip: "28001" }, "castGroup filtra _key/extra");
assert.deepEqual(buildPatch(posts, { address: null }).address, null, "group null -> null");
assert.deepEqual(buildPatch(posts, { address: {} }).address, {}, "group vacío -> {}");
assert.deepEqual(emptyValue(g), {}, "emptyValue group -> {}");

// 4. validación default por tipo
assert.equal(defaultValidateType(g, undefined), true, "group ausente y opcional pasa");
assert.equal(defaultValidateType({ ...g, required: true }, undefined), "El campo Dirección es obligatorio");
assert.equal(defaultValidateType({ ...g, required: true }, {}), true, "{} no es undefined (required del grupo)");
assert.equal(defaultValidateType(g, "no es objeto"), "El campo Dirección debe ser un objeto");

// 5. validación anidada por path: address.city requerida
const errs = validateFieldsData(
  sanitized,
  { title: "T", slug: "t", address: { street: "Av 1", city: "", zip: "1" } },
  { data: {}, operation: "create" },
);
const cityErr = errs.find((e: any) => String(e.field) === "address.city");
assert.ok(cityErr, `debe validar city requerida dentro del group: ${JSON.stringify(errs)}`);
assert.match(String(cityErr.message), /Ciudad/);

// 6. formatDraftValue / serializeDraftValue round-trip (cliente)
const fmt = {
  stringify: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
  resolveDefault: (v: unknown) => (v === null || v === undefined ? "" : String(v)),
};
const draft = formatDraftValue(
  meta,
  { street: "Av 1", city: "Madrid", zip: "28001" },
  "edit",
  fmt,
  false,
) as any;
assert.equal(draft.street, "Av 1");
assert.equal(draft.city, "Madrid");
const serialized = serializeDraftValue(meta, draft) as any;
assert.deepEqual(serialized, { street: "Av 1", city: "Madrid", zip: "28001" }, "serialize group mantiene campos");

// 7. collectErrors por path (cliente, modo submit): address.city
const badDraft = formatDraftValue(meta, { street: "ok", city: "", zip: "" }, "edit", fmt, false) as any;
const clientErrors = collectErrors(
  [meta],
  { address: badDraft },
  { mode: "edit", root: { address: badDraft }, event: "submit" },
);
assert.ok(clientErrors["address.city"], `error con path address.city: ${JSON.stringify(clientErrors)}`);
assert.ok(!clientErrors["address.street"], "street vacío y opcional no falla");

console.log("OK: oleada group asserts pasan");