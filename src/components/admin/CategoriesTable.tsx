"use client";

import { CrmPage, CrmTableScroll, STICKY_THEAD } from "@/components/admin/CrmTableFrame";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import type { Category } from "@prisma/client";
import { updateCategory, deleteCategory } from "@/actions/admin/categories";
import { CategoryForm } from "@/components/admin/CategoryForm";
import { CategoryActiveSwitch } from "@/components/admin/CategoryActiveSwitch";
import { DeleteButton } from "@/components/admin/DeleteButton";
import { Modal } from "@/components/Modal";
import { TableSearchInput } from "@/components/admin/TableSearchInput";
import { useRememberedState } from "@/components/admin/AdminPlaces";

type CategoryRow = Category & { _count: { products: number } };

export function CategoriesTable({ categories }: { categories: CategoryRow[] }) {
  const router = useRouter();
  const [selected, setSelected] = useState<CategoryRow | null>(null);
  const [search, setSearch] = useRememberedState("search", "");

  function close() {
    setSelected(null);
    router.refresh();
  }

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return categories;
    return categories.filter((category) =>
      [category.name, category.slug].join(" ").toLowerCase().includes(query)
    );
  }, [categories, search]);

  return (
    <CrmPage>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link
            href="/admin/crm/categories/new"
            aria-label="Добавить категорию"
            className="flex h-8 w-8 items-center justify-center rounded-md bg-green-600 text-lg font-bold leading-none text-white transition-opacity hover:opacity-90"
          >
            +
          </Link>
          <h1 className="text-lg font-semibold">Категории</h1>
        </div>
        <TableSearchInput value={search} onChange={setSearch} placeholder="Поиск по категориям..." />
      </div>

      {categories.length === 0 ? (
        <p className="mt-4 text-sm text-foreground/40">Категорий пока нет.</p>
      ) : filtered.length === 0 ? (
        <p className="mt-4 text-sm text-foreground/40">Ничего не найдено.</p>
      ) : (
        <CrmTableScroll>
        <table className="w-full text-sm">
          <thead className={STICKY_THEAD}>
            <tr className="border-b border-foreground/10 text-left text-foreground/50">
              <th className="py-2">Название</th>
              <th className="py-2">Slug</th>
              <th className="py-2">Товаров</th>
              <th className="py-2">На сайте</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((category) => (
              <tr
                key={category.id}
                onClick={() => setSelected(category)}
                className={`cursor-pointer border-b border-foreground/10 hover:bg-foreground/5 ${
                  category.isActive ? "" : "text-foreground/50"
                }`}
              >
                <td className="py-2">{category.name}</td>
                <td className="py-2 text-foreground/50">{category.slug}</td>
                <td className="py-2">{category._count.products}</td>
                <td className="py-2">
                  <CategoryActiveSwitch
                    categoryId={category.id}
                    name={category.name}
                    isActive={category.isActive}
                    productCount={category._count.products}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </CrmTableScroll>
      )}

      {selected && (
        <Modal onClose={() => setSelected(null)} maxWidthClassName="max-w-md">
          <h2 className="text-xl font-bold">Категория: {selected.name}</h2>
          <div className="mt-4">
            <CategoryActiveSwitch
              categoryId={selected.id}
              name={selected.name}
              isActive={categories.find((c) => c.id === selected.id)?.isActive ?? selected.isActive}
              productCount={selected._count.products}
              variant="checkbox"
            />
          </div>
          <CategoryForm
            initial={{
              name: selected.name,
              slug: selected.slug,
              metaTitle: selected.metaTitle ?? undefined,
              metaDescription: selected.metaDescription ?? undefined,
              h1: selected.h1 ?? undefined,
              description: selected.description ?? undefined,
            }}
            onSubmit={(input) => updateCategory(selected.id, input)}
            onSuccess={close}
          />

          <div className="mt-6 flex justify-end">
            <DeleteButton
              action={async () => {
                const result = await deleteCategory(selected.id);
                if (result.ok) close();
                return result;
              }}
              confirmText={`Удалить категорию «${selected.name}»?`}
              className="rounded-md bg-red-600 px-4 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-50"
            />
          </div>
        </Modal>
      )}
    </CrmPage>
  );
}
