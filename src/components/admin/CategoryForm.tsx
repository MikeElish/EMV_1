"use client";

import { useState, type FormEvent } from "react";
import type { CategoryInput } from "@/lib/validators/category";
import type { ActionResult } from "@/actions/admin/categories";

export function CategoryForm({
  initial,
  onSubmit,
  onSuccess,
}: {
  initial?: CategoryInput;
  onSubmit: (input: CategoryInput) => Promise<ActionResult>;
  onSuccess?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const formData = new FormData(event.currentTarget);
    // on create, onSubmit redirects server-side and this call never resolves
    const result = await onSubmit({
      name: String(formData.get("name") ?? ""),
      slug: String(formData.get("slug") ?? ""),
      metaTitle: String(formData.get("metaTitle") ?? ""),
      metaDescription: String(formData.get("metaDescription") ?? ""),
      h1: String(formData.get("h1") ?? ""),
      description: String(formData.get("description") ?? ""),
    });

    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSuccess?.();
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 max-w-md space-y-4">
      <div>
        <label htmlFor="name" className="text-sm text-foreground/60">
          Название
        </label>
        <input
          id="name"
          name="name"
          required
          defaultValue={initial?.name}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>
      <div>
        <label htmlFor="slug" className="text-sm text-foreground/60">
          Slug (латиницей, для URL)
        </label>
        <input
          id="slug"
          name="slug"
          required
          pattern="[a-z0-9-]+"
          defaultValue={initial?.slug}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>

      <hr className="border-foreground/10" />

      <div>
        <label htmlFor="metaTitle" className="text-sm text-foreground/60">
          SEO Title (если пусто — используется название)
        </label>
        <input
          id="metaTitle"
          name="metaTitle"
          defaultValue={initial?.metaTitle ?? ""}
          maxLength={120}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>
      <div>
        <label htmlFor="metaDescription" className="text-sm text-foreground/60">
          SEO Description
        </label>
        <textarea
          id="metaDescription"
          name="metaDescription"
          defaultValue={initial?.metaDescription ?? ""}
          maxLength={300}
          rows={3}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>
      <div>
        <label htmlFor="h1" className="text-sm text-foreground/60">
          H1 (если пусто — используется название)
        </label>
        <input
          id="h1"
          name="h1"
          defaultValue={initial?.h1 ?? ""}
          maxLength={200}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>
      <div>
        <label htmlFor="description" className="text-sm text-foreground/60">
          Описание категории (выводится под H1)
        </label>
        <textarea
          id="description"
          name="description"
          defaultValue={initial?.description ?? ""}
          maxLength={5000}
          rows={6}
          className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
        />
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <button
        type="submit"
        disabled={submitting}
        className="rounded-md bg-foreground px-6 py-2 font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? "Сохраняем..." : "Сохранить"}
      </button>
    </form>
  );
}
