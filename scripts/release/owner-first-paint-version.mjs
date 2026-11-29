// Add the reviewed read entrypoint while preserving the active owner runtime.
// All existing bindings inherit from one immutable version, including secrets.
export const FIRST_PAINT_OWNER = "cove-legal-authority-production";
export const FIRST_PAINT_PRIMARY = "4bd657ac-8789-403e-a28c-93aba8d0a989";
export const FIRST_PAINT_MODULE = "__cove_first_paint_read.mjs";
export const FIRST_PAINT_WRAPPER = "__cove_first_paint_owner.mjs";
export const FIRST_PAINT_UI_MODULE = "__cove_first_paint_ui_catalog.mjs";
const requireValue = (ok, reason) => {
  if (!ok) throw Error(reason);
};
export function prepareOwnerFirstPaintVersion(original, source, reviewedSha, uiSource) {
  requireValue(
    /^[a-f0-9-]{36}$/.test(original.id || "") && /^[a-f0-9]{40}$/.test(reviewedSha || ""),
    "first_paint_exact_version_required",
  );
  requireValue(
    /^[A-Za-z0-9_./-]+\.m?js$/.test(original.main_module || "") &&
      Array.isArray(original.modules) &&
      original.modules.some((m) => m.name === original.main_module),
    "first_paint_original_modules_required",
  );
  const b = original.bindings;
  requireValue(
    Array.isArray(b) &&
      b.some(
        (x) =>
          x.name === "PRIMARY_DB" &&
          x.type === "d1" &&
          (x.id || x.database_id) === FIRST_PAINT_PRIMARY,
      ) &&
      b.some((x) => x.name === "FORE_ENVIRONMENT" && x.text === "production") &&
      b.some((x) => x.name === "COVE_RIGHTS_OWNER_PRIMARY_ID" && x.text === FIRST_PAINT_PRIMARY) &&
      b.some((x) => x.name === "COVE_RIGHTS_OWNER_ENABLED" && x.text === "0"),
    "first_paint_original_owner_required",
  );
  const installed = original.main_module === FIRST_PAINT_WRAPPER;
  const existingRead = original.modules.find((x) => x.name === FIRST_PAINT_MODULE);
  const existingFlag = b.find((x) => x.name === "COVE_PRODUCTION_STOREFRONT_READ_ENABLED");
  const existingLimiter = b.find((x) => x.name === "COVE_STOREFRONT_READ_LIMITER");
  requireValue(
    installed
      ? existingRead &&
          existingFlag?.text === "1" &&
          existingLimiter?.type === "ratelimit" &&
          existingLimiter.namespace_id === "991731904" &&
          existingLimiter.simple?.limit === 180 &&
          existingLimiter.simple?.period === 60
      : !existingRead &&
          !existingFlag &&
          !existingLimiter &&
          !original.modules.some((x) => x.name === FIRST_PAINT_WRAPPER),
    "first_paint_installation_drift",
  );
  requireValue(
    typeof source === "string" &&
      source.includes("CoveStorefrontReadEntrypoint") &&
      source.length > 100,
    "first_paint_source_required",
  );
  const code = (name, text) => ({
    name,
    content_type: "application/javascript+module",
    content_base64: btoa(
      Array.from(new TextEncoder().encode(text), (x) => String.fromCharCode(x)).join(""),
    ),
  });
  const existingUi = original.modules.find((x) => x.name === FIRST_PAINT_UI_MODULE);
  const needsUi = source.includes("./" + FIRST_PAINT_UI_MODULE);
  requireValue(
    needsUi
      ? typeof uiSource === "string" &&
          uiSource.includes("selectedUiCatalog") &&
          uiSource.length > 100
      : uiSource === undefined && !existingUi,
    "first_paint_ui_module_required",
  );
  const modules = installed
    ? original.modules
        .filter((x) => x.name !== FIRST_PAINT_UI_MODULE)
        .map((x) => (x.name === FIRST_PAINT_MODULE ? code(FIRST_PAINT_MODULE, source) : x))
    : [...original.modules, code(FIRST_PAINT_MODULE, source)];
  if (needsUi) modules.push(code(FIRST_PAINT_UI_MODULE, uiSource));
  const wrapper = `export * from ${JSON.stringify("./" + original.main_module)};\nexport {default} from ${JSON.stringify("./" + original.main_module)};\nexport {CoveStorefrontReadEntrypoint} from './${FIRST_PAINT_MODULE}';\n`;
  const transport = b.find((x) => x.name === "COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT");
  requireValue(
    !transport || ["fetch-v1", "fetch-v2"].includes(transport.text),
    "first_paint_transport_drift",
  );
  const result = {
    main_module: FIRST_PAINT_WRAPPER,
    modules: installed ? modules : [...modules, code(FIRST_PAINT_WRAPPER, wrapper)],
    bindings: [
      ...(transport?.text === "fetch-v2"
        ? []
        : [
            {
              name: "COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT",
              type: "plain_text",
              text: "fetch-v2",
            },
          ]),
      ...b
        .filter(
          (x) => x.name !== "COVE_PRODUCTION_STOREFRONT_READ_TRANSPORT" || x.text === "fetch-v2",
        )
        .map((x) => ({ name: x.name, type: "inherit", version_id: original.id })),
      ...(installed
        ? []
        : [
            { name: "COVE_PRODUCTION_STOREFRONT_READ_ENABLED", type: "plain_text", text: "1" },
            {
              name: "COVE_STOREFRONT_READ_LIMITER",
              type: "ratelimit",
              namespace_id: "991731904",
              simple: { limit: 180, period: 60 },
            },
          ]),
    ],
    annotations: {
      "workers/message": `Typed first-paint read; existing owner runtime and bindings preserved; source ${reviewedSha}`,
    },
  };
  for (const key of [
    "compatibility_date",
    "compatibility_flags",
    "limits",
    "placement",
    "usage_model",
    "assets",
    "containers",
    "cache_options",
  ])
    if (original[key] !== undefined) result[key] = original[key];
  return result;
}
