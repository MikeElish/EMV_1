"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { OrderStatus } from "@prisma/client";
import { createBonusPaymentRequest, saveIssueAmount } from "@/actions/admin/bonuses";
import { Modal } from "@/components/Modal";
import { PeriodPicker } from "@/components/admin/PeriodPicker";
import { formatAdminPrice, rublesToKopecksRoundedUp } from "@/lib/money";
import type { Period } from "@/lib/period";
import type { BonusReportRow } from "@/lib/bonuses-report";
import { ORDER_STATUS_LABELS } from "@/lib/validators/orders";

function parseRubles(value: string): number {
  return parseFloat(value.replace(/\s/g, "").replace(",", "."));
}

function formatRubles(kopecks: number): string {
  return String(kopecks / 100).replace(".", ",");
}

function parsePercent(value: string): number {
  return parseFloat(value.replace(/\s/g, "").replace(",", "."));
}

function formatPercent(percent: number): string {
  return percent.toFixed(2).replace(".", ",");
}

function IssueAmountCell({
  row,
  period,
  editable,
}: {
  row: BonusReportRow;
  period: Period;
  editable: boolean;
}) {
  const router = useRouter();
  const [amountStr, setAmountStr] = useState(formatRubles(row.issueAmount));
  const [percentStr, setPercentStr] = useState(formatPercent(row.issuePercent));
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const locked = !editable || !row.managerId;

  useEffect(() => {
    setAmountStr(formatRubles(row.issueAmount));
    setPercentStr(formatPercent(row.issuePercent));
  }, [row.issueAmount, row.issuePercent]);

  function save(nextAmountKopecks: number) {
    if (!Number.isFinite(nextAmountKopecks) || nextAmountKopecks < 0) {
      return setError("Укажите сумму от нуля");
    }
    setError(null);
    startTransition(async () => {
      const result = await saveIssueAmount(
        row.companyId,
        row.managerId!,
        period.from,
        period.to,
        nextAmountKopecks
      );
      if (!result.ok) setError(result.error);
      else router.refresh();
    });
  }

  function handleAmountChange(value: string) {
    setAmountStr(value);
    if (row.bonus <= 0) return setPercentStr(formatPercent(0));
    const rub = parseRubles(value);
    const kopecks = Number.isFinite(rub) ? rublesToKopecksRoundedUp(rub) : NaN;
    const percent = Number.isFinite(kopecks) ? (kopecks / row.bonus) * 100 : 0;
    setPercentStr(formatPercent(percent));
  }

  function handlePercentChange(value: string) {
    setPercentStr(value);
    if (row.bonus <= 0) return setAmountStr(formatRubles(0));
    const percent = parsePercent(value);
    const kopecks = Number.isFinite(percent) ? Math.round((row.bonus * percent) / 100) : NaN;
    setAmountStr(formatRubles(kopecks));
  }

  function commitAmount() {
    const rub = parseRubles(amountStr);
    if (!Number.isFinite(rub)) return setError("Некорректная сумма");
    save(rublesToKopecksRoundedUp(rub));
  }

  function commitPercent() {
    const percent = parsePercent(percentStr);
    if (!Number.isFinite(percent)) return setError("Некорректный процент");
    const kopecks = row.bonus > 0 ? Math.round((row.bonus * percent) / 100) : 0;
    save(kopecks);
  }

  if (!editable) {
    return (
      <div className="flex justify-end gap-3">
        <span>{formatPercent(row.issuePercent)}%</span>
        <span>{formatAdminPrice(row.issueAmount)}</span>
      </div>
    );
  }

  return (
    <div onClick={(event) => event.stopPropagation()}>
      <div className="flex items-center justify-end gap-3">
        <div className="flex items-center gap-1">
          <input
            aria-label={`Процент к выдаче ${row.company}`}
            value={percentStr}
            onChange={(event) => handlePercentChange(event.target.value)}
            onBlur={commitPercent}
            onKeyDown={(event) => event.key === "Enter" && commitPercent()}
            disabled={locked || pending}
            inputMode="decimal"
            className="w-16 rounded border border-foreground/20 bg-transparent px-2 py-1 text-right text-sm disabled:opacity-50"
          />
          <span className="text-xs text-foreground/50">%</span>
        </div>
        <input
          aria-label={`Сумма к выдаче ${row.company}`}
          value={amountStr}
          onChange={(event) => handleAmountChange(event.target.value)}
          onBlur={commitAmount}
          onKeyDown={(event) => event.key === "Enter" && commitAmount()}
          disabled={locked || pending}
          inputMode="decimal"
          className="w-28 rounded border border-foreground/20 bg-transparent px-2 py-1 text-right text-sm disabled:opacity-50"
        />
      </div>
      {error && <p className="mt-1 text-right text-xs text-red-600">{error}</p>}
    </div>
  );
}

function BonusRequestAction({ row, period }: { row: BonusReportRow; period: Period }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const totalRequested = row.requests.reduce((sum, r) => sum + r.amount, 0);
  const remaining = Math.max(0, row.bonus - totalRequested);
  const defaultAmount = Math.min(row.issueAmount || remaining, remaining);
  const [amountStr, setAmountStr] = useState(formatRubles(defaultAmount));

  useEffect(() => {
    setAmountStr(formatRubles(defaultAmount));
  }, [defaultAmount]);

  if (!row.managerId) return <span className="text-xs text-foreground/40">Не назначен менеджер</span>;

  function submit() {
    const rub = parseRubles(amountStr);
    if (!Number.isFinite(rub) || rub <= 0) return setError("Укажите положительную сумму");
    const kopecks = rublesToKopecksRoundedUp(rub);
    setError(null);
    startTransition(async () => {
      const result = await createBonusPaymentRequest(row.companyId, row.managerId!, period.from, period.to, kopecks);
      if (!result.ok) setError(result.error);
      else {
        setOpen(false);
        router.refresh();
      }
    });
  }

  return (
    <>
      <div onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          disabled={pending || remaining <= 0}
          onClick={() => setOpen(true)}
          className="whitespace-nowrap rounded-md border border-foreground/20 px-2 py-1 text-xs hover:bg-foreground/5 disabled:opacity-40"
        >
          Заявка на оплату
        </button>
      </div>
      {open && (
        <Modal onClose={() => setOpen(false)} maxWidthClassName="max-w-md" title={`Заявка на выплату бонуса · ${row.company}`}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4 text-sm">
              <div className="text-foreground/50">Бонус за период</div>
              <div className="text-right">{formatAdminPrice(row.bonus)}</div>
              <div className="text-foreground/50">Уже в заявках</div>
              <div className="text-right">{formatAdminPrice(totalRequested)}</div>
              <div className="text-foreground/50">Остаток к выдаче</div>
              <div className="text-right font-medium">{formatAdminPrice(remaining)}</div>
            </div>
            {row.requests.length > 0 && (
              <div>
                <div className="mb-1 text-xs text-foreground/50">Созданные заявки</div>
                <div className="max-h-32 overflow-y-auto rounded border border-foreground/10">
                  {row.requests.map((r) => (
                    <div key={r.number} className="flex items-center justify-between border-b border-foreground/10 px-3 py-1.5 text-sm last:border-0">
                      <Link href="/admin/finance/payment-requests" className="text-blue-600 hover:underline dark:text-blue-400">
                        № {r.number}
                      </Link>
                      <span className="text-foreground/70">{formatAdminPrice(r.amount)} · {r.status}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label className="mb-1 block text-xs text-foreground/50">Сумма заявки</label>
              <input
                type="text"
                inputMode="decimal"
                value={amountStr}
                onChange={(event) => setAmountStr(event.target.value)}
                onKeyDown={(event) => event.key === "Enter" && submit()}
                disabled={pending}
                className="w-full rounded border border-foreground/20 bg-transparent px-3 py-2 text-right"
              />
            </div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                disabled={pending}
                className="rounded-md border border-foreground/20 px-3 py-1.5 text-sm hover:bg-foreground/5 disabled:opacity-40"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={pending || remaining <= 0}
                className="rounded-md bg-foreground px-3 py-1.5 text-sm text-background hover:bg-foreground/90 disabled:opacity-40"
              >
                {pending ? "Создаём…" : "Создать заявку"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}

export function BonusesReportView({
  period,
  rows,
  canEditBonus,
}: {
  period: Period;
  rows: BonusReportRow[];
  canEditBonus: boolean;
}) {
  const [selected, setSelected] = useState<BonusReportRow | null>(null);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Бонусы · {period.label}</h1>
        <PeriodPicker period={period} path="/admin/finance/bonuses" />
      </div>
      <p className="mt-1 text-xs text-foreground/50">
        В начисление входят только оплаченные покупателем позиции по счетам выбранного периода. Бонус равен сумме бонусов, указанных в CRM → Заказы.
      </p>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full min-w-[980px] text-sm">
          <thead>
            <tr className="border-b border-foreground/10 text-left text-xs text-foreground/50">
              <th className="py-2 pr-3 font-normal">Компания</th>
              <th className="py-2 pr-3 text-right font-normal">Поступления</th>
              <th className="py-2 pr-3 text-right font-normal">Продажи</th>
              <th className="py-2 pr-3 text-right font-normal">Себестоимость</th>
              <th className="py-2 pr-3 text-right font-normal">Наценка</th>
              <th className="py-2 pr-3 text-right font-normal">Бонус</th>
              <th className="py-2 pr-3 text-right font-normal">% к выдаче</th>
              <th className="py-2 pr-3 text-right font-normal">К выдаче</th>
              <th className="py-2 pr-3 text-right font-normal">Выдано</th>
              <th className="py-2 font-normal">Действия</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={10} className="py-6 text-center text-foreground/40">За период нет оплаченных покупателем позиций по выставленным счетам.</td></tr>
            ) : rows.map((row) => (
              <tr key={row.key} onClick={() => setSelected(row)} className="cursor-pointer border-b border-foreground/10 hover:bg-foreground/5">
                <td className="py-2 pr-3">
                  <span className="font-medium">{row.company}</span>
                  <span className="block text-xs text-foreground/50">{row.manager}</span>
                </td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">{formatAdminPrice(row.income)}</td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">{formatAdminPrice(row.sales)}</td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">
                  {formatAdminPrice(row.cost)}
                  {row.unknownCostLines > 0 && <span className="ml-1 text-xs text-amber-600" title={`Нет закупочной цены у ${row.unknownCostLines} поз.`}>*</span>}
                </td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">{formatAdminPrice(row.margin)}</td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">{formatAdminPrice(row.bonus)}</td>
                <td className="py-2 pr-3 text-right" colSpan={2}>
                  <IssueAmountCell key={`${row.key}:${period.from}:${period.to}:${row.issueAmount}`} row={row} period={period} editable={canEditBonus} />
                </td>
                <td className="whitespace-nowrap py-2 pr-3 text-right">{formatAdminPrice(row.issued)}</td>
                <td className="py-2"><BonusRequestAction row={row} period={period} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.some((row) => row.unknownCostLines > 0) && (
        <p className="mt-2 text-xs text-amber-700 dark:text-amber-400">* Себестоимость занижена: для части позиций не найдена закупочная цена.</p>
      )}
      {selected && (
        <Modal onClose={() => setSelected(null)} maxWidthClassName="max-w-3xl" title={`${selected.company} · заказы`}>
          <h2 className="text-lg font-semibold">{selected.company}</h2>
          <p className="mt-1 text-sm text-foreground/50">Менеджер: {selected.manager}</p>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="border-b border-foreground/10 text-left text-xs text-foreground/50">
                  <th className="py-2 pr-3 font-normal">Заказ</th>
                  <th className="py-2 pr-3 font-normal">Статус</th>
                  <th className="py-2 pr-3 font-normal">Дата поставки</th>
                  <th className="py-2 font-normal">Статус оплаты</th>
                </tr>
              </thead>
              <tbody>
                {selected.orders.map((order) => (
                  <tr key={order.orderNumber} className="border-b border-foreground/10">
                    <td className="py-2 pr-3">
                      <Link href={`/admin/crm/orders?orderNumber=${encodeURIComponent(order.orderNumber)}`} className="underline underline-offset-2" onClick={() => setSelected(null)}>
                        {order.orderNumber}
                      </Link>
                    </td>
                    <td className="py-2 pr-3">{ORDER_STATUS_LABELS[order.status as OrderStatus] ?? order.status}</td>
                    <td className="py-2 pr-3">{order.deliveryDate}</td>
                    <td className="py-2">{order.paymentStatus}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Modal>
      )}
    </div>
  );
}
