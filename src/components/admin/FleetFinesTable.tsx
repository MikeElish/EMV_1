"use client";

import { useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { FleetFineType } from "@prisma/client";
import { formatRubPrecise } from "@/lib/money";
import { Modal } from "@/components/Modal";
import { DocumentFileLink } from "@/components/admin/DocumentFileLink";
import { createFleetFine, deleteFleetFine } from "@/actions/admin/taxi-fines";
import { DeleteButton } from "@/components/admin/DeleteButton";

export type FleetFineRow = {
  id: string;
  type: FleetFineType;
  number: string;
  date: Date;
  amount: number;
  fileName: string | null;
  fileUrl: string | null;
  note: string | null;
};

const inputClass =
  "mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 text-sm outline-none focus:border-foreground/50";

function today() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
}

export function FleetFinesTable({
  fines,
  isDriver,
  drivers,
}: {
  fines: FleetFineRow[];
  isDriver: boolean;
  drivers: { id: string; name: string }[];
}) {
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await createFleetFine(new FormData(event.currentTarget));
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setCreating(false);
      router.refresh();
    });
  }

  return (
    <>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => setCreating(true)}
          aria-label="Новый штраф"
          className="flex h-8 w-8 items-center justify-center rounded-md bg-green-600 text-lg font-bold text-white"
        >
          +
        </button>
        <h1 className="text-lg font-semibold">Штрафы</h1>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-foreground/50">
            <tr>
              <th className="py-2 pr-4">Тип</th>
              <th className="py-2 pr-4">№ штрафа</th>
              <th className="py-2 pr-4">Дата</th>
              <th className="py-2 pr-4 text-right">Сумма</th>
              <th className="py-2 pr-4">Комментарий</th>
              <th className="py-2 pr-4">Файл</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {fines.map((fine) => (
              <tr key={fine.id} className="border-b border-foreground/10">
                <td className="py-2 pr-4">{fine.type === "INTERNAL" ? "Внутренний" : "Внешний"}</td>
                <td className="py-2 pr-4 font-medium">{fine.number}</td>
                <td className="whitespace-nowrap py-2 pr-4">{new Date(fine.date).toLocaleDateString("ru-RU")}</td>
                <td className="py-2 pr-4 text-right tabular-nums">{formatRubPrecise(fine.amount)}</td>
                <td className="py-2 pr-4">{fine.note ?? "—"}</td>
                <td className="py-2 pr-4">
                  {fine.fileUrl ? <DocumentFileLink fileUrl={fine.fileUrl} fileName={fine.fileName ?? "Файл"} /> : "—"}
                </td>
                <td className="py-2">
                  <DeleteButton action={async () => {
                    const result = await deleteFleetFine(fine.id);
                    if (result.ok) router.refresh();
                    return result;
                  }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {fines.length === 0 && <p className="py-8 text-center text-sm text-foreground/40">Штрафов пока нет.</p>}
      </div>
      {creating && (
        <Modal onClose={() => setCreating(false)} maxWidthClassName="max-w-xl">
          <h2 className="text-lg font-semibold">Новый штраф</h2>
          <form onSubmit={submit} className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm text-foreground/60">Тип *</label>
                <select name="type" required defaultValue="INTERNAL" className={inputClass}>
                  <option value="INTERNAL">Внутренний</option>
                  <option value="EXTERNAL">Внешний</option>
                </select>
              </div>
              <div>
                <label className="text-sm text-foreground/60">№ штрафа *</label>
                <input name="number" required className={inputClass} />
              </div>
            </div>
            {!isDriver && (
              <div>
                <label className="text-sm text-foreground/60">Водитель *</label>
                <select name="driverId" required className={inputClass} defaultValue="">
                  <option value="">Выберите водителя</option>
                  {drivers.map((driver) => (
                    <option key={driver.id} value={driver.id}>{driver.name}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="text-sm text-foreground/60">Дата *</label>
                <input name="date" type="date" required defaultValue={today()} className={inputClass} />
              </div>
              <div>
                <label className="text-sm text-foreground/60">Сумма, ₽ *</label>
                <input name="amount" required inputMode="decimal" className={inputClass} />
              </div>
            </div>
            <div>
              <label className="text-sm text-foreground/60">Комментарий</label>
              <textarea name="note" rows={3} className={inputClass} />
            </div>
            <div>
              <label className="text-sm text-foreground/60">Файлы</label>
              <input name="file" type="file" className="mt-2 block w-full text-sm" />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end">
              <button disabled={pending} className="rounded-md bg-green-600 px-5 py-2 text-sm font-medium text-white disabled:opacity-50">
                {pending ? "Сохраняем..." : "Сохранить"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
