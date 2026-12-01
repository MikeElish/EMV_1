"use client";

import { useState, type FormEvent } from "react";
import { updateCompanyContract, type ActionResult } from "@/actions/crm/companies";

export function CompanyContractForm({
  companyId,
  initial,
  onSuccess,
}: {
  companyId: string;
  initial?: { hasContract: boolean; contract: string | null };
  onSuccess?: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [hasContract, setHasContract] = useState(initial?.hasContract ?? false);
  const [contract, setContract] = useState(initial?.contract ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSubmitting(true);

    const result: ActionResult = await updateCompanyContract(companyId, {
      hasContract,
      contract: hasContract ? contract || undefined : undefined,
    });

    setSubmitting(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    onSuccess?.();
  }

  return (
    <form onSubmit={handleSubmit} className="mt-6 max-w-xl space-y-4">
      <div>
        <label className="flex items-center gap-2 text-sm text-foreground/60">
          <input
            type="checkbox"
            checked={hasContract}
            onChange={(e) => setHasContract(e.target.checked)}
          />
          Договор заключён
        </label>
        <input
          type="text"
          value={contract}
          disabled={!hasContract}
          onChange={(e) => setContract(e.target.value)}
          placeholder="Номер/реквизиты договора"
          className="mt-2 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50 disabled:opacity-40"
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
