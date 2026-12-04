"use client";

import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { Modal } from "@/components/Modal";
import { formatAdminPrice } from "@/lib/money";
import { formatOrderLineUnitPrice } from "@/lib/order-pricing";
import { getOrderRealizations, processOrderRealization } from "@/actions/admin/realization";
import type { OrderRow } from "@/components/admin/OrdersTable";

const inputClass =
  "mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 text-sm outline-none focus:border-foreground/50";

type OrderLine = OrderRow["items"][number];

function shippedLineTotal(line: OrderLine, shipQty: number): number {
  if (shipQty <= 0) return 0;
  const base = line.priceSnapshot * shipQty;
  const bonus = line.quantity ? Math.round((line.bonus ?? 0) * (shipQty / line.quantity)) : line.bonus ?? 0;
  return base + bonus;
}

function defaultShipQty(line: OrderLine): number {
  const stock = line.product?.stock ?? 0;
  return Math.min(line.quantity, Math.max(0, stock));
}

export function OrderRealizationModal({
  order,
  onClose,
  onDone,
}: {
  order: OrderRow;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const readyLines = useMemo(
    () => order.items.filter((item) => item.status === "READY_TO_SHIP" && !item.cancelled),
    [order]
  );
  const [quantities, setQuantities] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const line of readyLines) init[line.id] = defaultShipQty(line);
    return init;
  });
  const [realizations, setRealizations] = useState<{ ref: string; number: string; date: Date; amount: number }[]>([]);
  const [selectedRef, setSelectedRef] = useState("");
  const [loadingRealizations, setLoadingRealizations] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    let cancelled = false;
    getOrderRealizations(order.id).then((r) => {
      if (cancelled) return;
      if (!r.ok) {
        setError(r.error);
        setLoadingRealizations(false);
        return;
      }
      setRealizations(r.realizations ?? []);
      setLoadingRealizations(false);
    });
    return () => {
      cancelled = true;
    };
  }, [order.id]);

  const linesToShip = readyLines.filter((l) => (quantities[l.id] ?? 0) > 0);
  const shipTotal = linesToShip.reduce((sum, l) => sum + shippedLineTotal(l, quantities[l.id] ?? 0), 0);
  const extraCostsTotal = order.extraCosts?.reduce((sum, e) => sum + e.amount, 0) ?? 0;
  const grandTotal = shipTotal + extraCostsTotal;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedRef) return setError("Выберите реализацию из 1С");
    const body = new FormData(event.currentTarget);
    body.set("orderId", order.id);
    body.set("saleRef", selectedRef);
    body.set("quantities", JSON.stringify(quantities));
    setError(null);
    startTransition(async () => {
      const r = await processOrderRealization(body);
      if (!r.ok) setError(r.error);
      else onDone(r.message);
    });
  }

  return (
    <Modal onClose={onClose} maxWidthClassName="max-w-3xl" title={`Реализация · заказ ${order.orderNumber}`}>
      <p className="text-sm text-foreground/60">
        {order.buyerCompany?.name ?? order.customerName} · {linesToShip.length} поз. на {formatAdminPrice(shipTotal)}
      </p>
      <form onSubmit={submit} className="mt-4 space-y-4">
        <div className="max-h-[40vh] overflow-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-foreground/50">
              <tr>
                <th className="py-2 pr-3">№</th>
                <th className="py-2 pr-3">Наименование</th>
                <th className="py-2 pr-3 text-right">Заказано</th>
                <th className="py-2 pr-3 text-right">В наличии</th>
                <th className="py-2 pr-3 text-right">Цена</th>
                <th className="py-2 pr-3 text-right">К отгрузке</th>
                <th className="py-2 pr-3 text-right">Сумма</th>
              </tr>
            </thead>
            <tbody>
              {readyLines.map((line, idx) => {
                const shipQty = quantities[line.id] ?? 0;
                return (
                  <tr key={line.id} className="border-b border-foreground/10">
                    <td className="py-2 pr-3">{idx + 1}</td>
                    <td className="py-2 pr-3">
                      <div>{line.product?.name ?? line.nameSnapshot}</div>
                      <div className="text-xs text-foreground/50">{line.product?.sku}</div>
                    </td>
                    <td className="py-2 pr-3 text-right">{line.quantity}</td>
                    <td className="py-2 pr-3 text-right">{line.product?.stock ?? 0}</td>
                    <td className="py-2 pr-3 text-right">{formatOrderLineUnitPrice(line)}</td>
                    <td className="py-2 pr-3 text-right">
                      <input
                        type="number"
                        min={0}
                        max={line.quantity}
                        value={shipQty}
                        onChange={(e) =>
                          setQuantities((prev) => ({
                            ...prev,
                            [line.id]: Math.min(line.quantity, Math.max(0, Number(e.target.value) || 0)),
                          }))
                        }
                        className="w-20 rounded border border-foreground/20 bg-transparent px-2 py-1 text-right"
                      />
                    </td>
                    <td className="py-2 pr-3 text-right">{formatAdminPrice(shippedLineTotal(line, shipQty))}</td>
                  </tr>
                );
              })}
              {readyLines.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-4 text-center text-foreground/40">
                    Нет позиций «Готов к отгрузке»
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="flex justify-end text-sm">
          <div className="space-y-1 text-right">
            <div className="text-foreground/60">
              Товаров на {formatAdminPrice(shipTotal)}
              {extraCostsTotal > 0 && <span className="ml-2">+ доп. расходы {formatAdminPrice(extraCostsTotal)}</span>}
            </div>
            <div className="text-lg font-medium">Итого: {formatAdminPrice(grandTotal)}</div>
          </div>
        </div>

        <div>
          <label className="block text-sm text-foreground/60">Реализация в 1С</label>
          {loadingRealizations ? (
            <p className="py-2 text-sm text-foreground/50">Загружаем список из 1С…</p>
          ) : realizations.length === 0 ? (
            <p className="py-2 text-sm text-amber-600">Нет доступных реализаций в 1С для этого контрагента</p>
          ) : (
            <select
              name="saleRef"
              value={selectedRef}
              onChange={(e) => setSelectedRef(e.target.value)}
              required
              className={inputClass}
            >
              <option value="">— выберите —</option>
              {realizations.map((r) => (
                <option key={r.ref} value={r.ref}>
                  № {r.number} от {new Date(r.date).toLocaleDateString("ru-RU")} · {formatAdminPrice(r.amount)}
                </option>
              ))}
            </select>
          )}
        </div>

        <div>
          <label className="block text-sm text-foreground/60">УПД (если уже сформирован в 1С)</label>
          <input name="updFile" type="file" accept=".pdf" className="mt-2 block w-full text-sm" />
          <p className="mt-1 text-xs text-foreground/50">
            Если файл не прикреплён, УПД будет сгенерирован на сайте по данным реализации из 1С.
          </p>
        </div>

        {error && <p className="text-sm text-red-600">{error}</p>}

        <div className="flex justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            className="rounded-md border border-foreground/20 px-4 py-2 text-sm hover:bg-foreground/5 disabled:opacity-50"
          >
            Отмена
          </button>
          <button
            type="submit"
            disabled={pending || readyLines.length === 0 || realizations.length === 0 || !selectedRef}
            className="rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background hover:bg-foreground/90 disabled:opacity-50"
          >
            {pending ? "Отгружаем…" : "Отгрузить"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
