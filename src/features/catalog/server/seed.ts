import { Prisma, type PrismaClient } from "@/generated/prisma/client";
import { CATALOG, type CatalogCategory } from "@/features/catalog/server/catalog-data";
import { FieldSchemaError, parseFieldSchema } from "@/features/catalog/server/field-schema";

export type SeedCatalogSummary = { categories: number; subCategories: number; createdCategories: number; createdSubCategories: number };

export type SeedCatalogOptions = {
  /** Reset existing rows to the data in catalog-data.ts. Default false: never touch what an admin changed. */
  overwrite?: boolean;
  /** For tests. */
  catalog?: readonly CatalogCategory[];
};

function validate(catalog: readonly CatalogCategory[]) {
  const dup = (values: string[], what: string) => {
    const seen = new Set<string>();
    for (const v of values) {
      if (seen.has(v)) throw new Error(`Duplicate ${what}: ${v}`);
      seen.add(v);
    }
  };
  dup(catalog.map((c) => c.key), "category key");
  dup(catalog.map((c) => c.name), "category name");
  for (const c of catalog) {
    dup(c.subCategories.map((s) => s.key), `sub-category key in ${c.key}`);
    try {
      parseFieldSchema(c.fields);
    } catch (error) {
      if (error instanceof FieldSchemaError) throw new Error(`Category "${c.key}": ${error.message}`);
      throw error;
    }
  }
}

/**
 * Writes the catalog (categories, sub-categories) and the resolver groups they need.
 * Safe for production: it creates no users, and by default it only ADDS what is missing.
 * Everything happens in one transaction, so an invalid entry writes nothing.
 */
export async function seedCatalog(db: PrismaClient, options: SeedCatalogOptions = {}): Promise<SeedCatalogSummary> {
  const catalog = options.catalog ?? CATALOG;
  const overwrite = options.overwrite ?? false;
  validate(catalog); // before any write

  let createdCategories = 0;
  let createdSubCategories = 0;
  let subCategories = 0;

  await db.$transaction(async (tx) => {
    // Groups: create when missing. Never touch an existing group (its lead is set elsewhere).
    const groupNames = [...new Set(catalog.map((c) => c.group))];
    for (const name of groupNames) await tx.group.upsert({ where: { name }, create: { name }, update: {} });
    const groups = new Map((await tx.group.findMany({ where: { name: { in: groupNames } } })).map((g) => [g.name, g.id]));

    for (const c of catalog) {
      const data = {
        name: c.name,
        icon: c.icon,
        position: c.position,
        needsApproval: c.needsApproval,
        fieldSchema: c.fields as unknown as Prisma.InputJsonValue,
        active: true,
        groupId: groups.get(c.group)!,
      };
      const existing = await tx.category.findUnique({ where: { key: c.key } });
      let categoryId: string;
      if (!existing) {
        categoryId = (await tx.category.create({ data: { key: c.key, ...data } })).id;
        createdCategories++;
      } else {
        categoryId = existing.id;
        if (overwrite) await tx.category.update({ where: { id: categoryId }, data });
      }

      for (const [index, s] of c.subCategories.entries()) {
        subCategories++;
        const found = await tx.subCategory.findUnique({ where: { categoryId_key: { categoryId, key: s.key } } });
        if (!found) {
          await tx.subCategory.create({ data: { categoryId, key: s.key, name: s.name, position: index + 1 } });
          createdSubCategories++;
        } else if (overwrite) {
          await tx.subCategory.update({ where: { id: found.id }, data: { name: s.name, position: index + 1, active: true } });
        }
      }
    }
  });

  return { categories: catalog.length, subCategories, createdCategories, createdSubCategories };
}
