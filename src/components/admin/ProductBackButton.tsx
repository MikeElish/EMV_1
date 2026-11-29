"use client";

import { useRouter } from "next/navigation";

type Props = {
  /** When true, a confirmation dialog is shown before leaving. */
  hasChanges?: boolean;
};

/** Back to the page the card was opened from; the list restores its place itself. */
export function ProductBackButton({ hasChanges }: Props) {
  const router = useRouter();

  function back() {
    if (hasChanges && !confirm("Выход без сохранения. Заполненные поля будут потеряны. Продолжить?")) {
      return;
    }
    router.push("/admin/crm/products");
  }

  return (
    <button
      type="button"
      onClick={back}
      className="inline-flex items-center gap-1.5 rounded-md border border-foreground/20 px-4 py-2 text-sm font-medium transition-colors hover:bg-foreground/5"
    >
      <span aria-hidden>←</span> Назад
    </button>
  );
}
