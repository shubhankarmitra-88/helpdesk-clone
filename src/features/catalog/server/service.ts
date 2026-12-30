import type { PrismaClient } from "@/generated/prisma/client";
import { parseFieldSchema, type FieldDef } from "@/features/catalog/server/field-schema";
import { getLogger } from "@/shared/server/log";

/** What the request form needs. No group, no ids: the API uses stable keys. */
export type CatalogCategoryDto = {
  key: string;
  name: string;
  icon: string;
  needsApproval: boolean;
  subCategories: { key: string; name: string }[];
  fields: FieldDef[];
};

/**
 * The active categories in display order, with their active sub-categories and field definitions.
 * A category whose stored field schema is invalid (a bad edit) is skipped and logged,
 * so one bad row does not take the whole form down.
 */
export async function listCatalog(db: PrismaClient): Promise<CatalogCategoryDto[]> {
  const rows = await db.category.findMany({
    where: { active: true },
    orderBy: [{ position: "asc" }, { key: "asc" }],
    select: {
      key: true,
      name: true,
      icon: true,
      needsApproval: true,
      fieldSchema: true,
      subCategories: { where: { active: true }, orderBy: [{ position: "asc" }, { key: "asc" }], select: { key: true, name: true } },
    },
  });

  const list: CatalogCategoryDto[] = [];
  for (const row of rows) {
    let fields: FieldDef[];
    try {
      fields = parseFieldSchema(row.fieldSchema);
    } catch (err) {
      getLogger().error({ category: row.key, err }, "catalog: invalid field schema, category skipped");
      continue;
    }
    list.push({ key: row.key, name: row.name, icon: row.icon, needsApproval: row.needsApproval, subCategories: row.subCategories, fields });
  }
  return list;
}
