"use client";

import { useLayoutEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { TaxiOrderType } from "@prisma/client";
import { Modal } from "@/components/Modal";
import { TableSearchInput } from "@/components/admin/TableSearchInput";
import { saveTaxiOrder, syncTaxiFleetOrders, saveTaxiOrderCommissions } from "@/actions/admin/taxi-logistics";
import { formatAdminPrice } from "@/lib/money";
import { CrmTableScroll } from "@/components/admin/CrmTableFrame";

export type TaxiOrderRow = {
  id: string;
  number: string;
  type: TaxiOrderType;
  date: Date;
  driverId: string | null;
  driverName: string;
  originAddress: string | null;
  destinationAddress: string | null;
  customerPhone: string | null;
  cargoDescription: string | null;
  fleetOrderId: string | null;
  fleetOrderUrl: string | null;
  mapUrl: string | null;
  workStartedAt: Date | null;
  workFinishedAt: Date | null;
  orderAmount: number;
  tipAmount: number;
  cashAmount: number;
  cashlessAmount: number;
  serviceCommission: number;
  serviceVat: number;
  parkCommission: number;
  taxRetention: number;
  fuelDeduction: number;
  fineDeduction: number;
  repairDeduction: number;
  comment: string | null;
  shift: { type: "FIRST" | "SECOND" | "FREE" } | null;
};

const inputClass =
  "mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 text-sm outline-none focus:border-foreground/50";

const typeLabel: Record<TaxiOrderType, string> = {
  YANDEX: "Яндекс.Флот",
  TAXI: "Такси",
  CARGO: "Грузовой",
  INTERNAL: "Внутренняя логистика",
};

function dateKey(value: Date) {
  return new Date(value).toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
}

function dateLabel(value: Date) {
  return new Date(value).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" });
}

function today() {
  return new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
}

function shiftLabel(order: TaxiOrderRow) {
  return order.shift?.type === "FIRST" ? "1 смена" : order.shift?.type === "SECOND" ? "2 смена" : order.shift?.type === "FREE" ? "Свободная" : "—";
}

function retained(order: TaxiOrderRow) {
  return order.serviceCommission + order.serviceVat + order.parkCommission +
    order.taxRetention + order.fuelDeduction + order.fineDeduction + order.repairDeduction;
}

function income(order: TaxiOrderRow) {
  return order.orderAmount + order.tipAmount - retained(order);
}

export function TaxiLogisticsTable({
  orders,
  drivers,
  isDriver,
}: {
  orders: TaxiOrderRow[];
  drivers: { id: string; name: string }[];
  isDriver: boolean;
}) {
  const router = useRouter();
  const [grouped, setGrouped] = useState(true);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const [selected, setSelected] = useState<TaxiOrderRow | null>(null);
  const [type, setType] = useState<TaxiOrderType>("TAXI");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [commissionError, setCommissionError] = useState<string | null>(null);
  const [serviceCommission, setServiceCommission] = useState("");
  const [serviceVat, setServiceVat] = useState("");
  const [parkCommission, setParkCommission] = useState("");
  const [taxRetention, setTaxRetention] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [typeFilter, setTypeFilter] = useState<TaxiOrderType | "">("");
  const [detailGroup, setDetailGroup] = useState<{ date: string; driverName: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingScroll = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (pendingScroll.current !== null && scrollRef.current) {
      scrollRef.current.scrollTop = pendingScroll.current;
      pendingScroll.current = null;
    }
  }, [grouped, detailGroup]);

  function openOrder(order: TaxiOrderRow) {
    setSelected(order);
    setCommissionError(null);
    setServiceCommission(String(order.serviceCommission / 100));
    setServiceVat(String(order.serviceVat / 100));
    setParkCommission(String(order.parkCommission / 100));
    setTaxRetention(String(order.taxRetention / 100));
  }

  function toKopecks(value: string) {
    const parsed = Number(value.replace(",", ".").replace(/\s/g, ""));
    return Number.isFinite(parsed) ? Math.round(parsed * 100) : -1;
  }
  const [driverId, setDriverId] = useState("");
  const [driverName, setDriverName] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((order) => {
      if (detailGroup) {
        if (dateKey(order.date) !== detailGroup.date || order.driverName !== detailGroup.driverName) return false;
      }
      if (dateFrom && dateKey(order.date) < dateFrom) return false;
      if (dateTo && dateKey(order.date) > dateTo) return false;
      if (typeFilter && order.type !== typeFilter) return false;
      if (!q) return true;
      return [
        order.number, order.driverName, order.originAddress, order.destinationAddress,
        order.customerPhone, order.cargoDescription, typeLabel[order.type],
      ].filter(Boolean).join(" ").toLowerCase().includes(q);
    });
  }, [orders, search, detailGroup, dateFrom, dateTo, typeFilter]);

  const groups = useMemo(() => {
    const map = new Map<string, TaxiOrderRow[]>();
    for (const order of filtered) {
      const key = `${dateKey(order.date)}|${order.driverName}`;
      map.set(key, [...(map.get(key) ?? []), order]);
    }
    return [...map.entries()].map(([key, rows]) => ({ key, date: rows[0].date, driverName: rows[0].driverName, rows }));
  }, [filtered]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await saveTaxiOrder(new FormData(event.currentTarget));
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
      <div className="flex shrink-0 flex-wrap items-center gap-3">
        <button type="button" onClick={() => setCreating(true)} aria-label="Новый заказ"
          className="flex h-8 w-8 items-center justify-center rounded-md bg-green-600 text-lg font-bold text-white">+</button>
        <h1 className="text-lg font-semibold">Логистика</h1>
        {!isDriver && <button
          type="button"
          disabled={syncing}
          onClick={async () => {
            setSyncing(true);
            setSyncMessage(null);
            const result = await syncTaxiFleetOrders();
            setSyncing(false);
            setSyncMessage(result.ok
              ? `Синхронизировано: добавлено ${result.imported}, обновлено ${result.updated}`
              : result.error);
            if (result.ok) router.refresh();
          }}
          className="rounded-md border border-foreground/20 px-3 py-1.5 text-sm hover:bg-foreground/5 disabled:opacity-50"
        >
          {syncing ? "Синхронизация..." : "Синхронизировать Яндекс.Флот"}
        </button>}
        {!isDriver && syncMessage && <span className="text-xs text-foreground/60">{syncMessage}</span>}
        {detailGroup && (
          <button
            type="button"
            onClick={() => {
              setDetailGroup(null);
              setGrouped(true);
            }}
            className="rounded-md border border-foreground/20 px-3 py-1.5 text-sm hover:bg-foreground/5"
          >
            Назад
          </button>
        )}
        <label className="ml-2 flex items-center gap-2 text-sm text-foreground/70">
          <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
          Группировать по дате
        </label>
        <div className="flex items-center gap-2">
          <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className={inputClass} aria-label="Дата с" />
          <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className={inputClass} aria-label="Дата по" />
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as TaxiOrderType | "")} className={inputClass} aria-label="Тип заказа">
            <option value="">Все типы</option>
            {Object.entries(typeLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="ml-auto"><TableSearchInput value={search} onChange={setSearch} placeholder="Поиск..." /></div>
      </div>

      <CrmTableScroll ref={scrollRef} className="mt-4">
        {grouped ? (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background text-left text-foreground/50">
              <tr>
                <th className="py-2 pr-4">Дата</th><th className="py-2 pr-4">ФИО водителя</th>
                <th className="py-2 pr-4 text-right">Выполнено заказов</th><th className="py-2 pr-4 text-right">Сумма заказов</th>
                <th className="py-2 pr-4 text-right">Наличные</th><th className="py-2 pr-4 text-right">Безнал</th>
                <th className="py-2 pr-4 text-right">Комиссии сервиса</th><th className="py-2 pr-4 text-right">Комиссия парка</th>
                <th className="py-2 pr-4 text-right">Иные удержания</th><th className="py-2 text-right">Доход водителя</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => {
                const sum = (field: keyof TaxiOrderRow) => group.rows.reduce((s, r) => s + Number(r[field]), 0);
                const incomeSum = group.rows.reduce((s, r) => s + income(r), 0);
                const retainedSum = group.rows.reduce((s, r) => s + retained(r), 0);
                return (
                  <tr
                    key={group.key}
                    onClick={() => {
                      pendingScroll.current = scrollRef.current?.scrollTop ?? 0;
                      setDetailGroup({ date: dateKey(group.date), driverName: group.driverName });
                      setGrouped(false);
                    }}
                    className="cursor-pointer border-b border-foreground/10 hover:bg-foreground/5"
                  >
                    <td className="py-2 pr-4">{dateLabel(group.date)}</td><td className="py-2 pr-4">{group.driverName}</td>
                    <td className="py-2 pr-4 text-right">{group.rows.length}</td>
                    <td className="py-2 pr-4 text-right">{formatAdminPrice(sum("orderAmount") + sum("tipAmount"))}</td>
                    <td className="py-2 pr-4 text-right">{formatAdminPrice(sum("cashAmount"))}</td>
                    <td className="py-2 pr-4 text-right">{formatAdminPrice(sum("cashlessAmount"))}</td>
                    <td className="py-2 pr-4 text-right">{formatAdminPrice(sum("serviceCommission") + sum("serviceVat"))}</td>
                    <td className="py-2 pr-4 text-right">{formatAdminPrice(sum("parkCommission"))}</td>
                    <td className="py-2 pr-4 text-right">{formatAdminPrice(retainedSum - sum("serviceCommission") - sum("serviceVat") - sum("parkCommission"))}</td>
                    <td className="py-2 text-right font-medium">{formatAdminPrice(incomeSum)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        ) : (
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background text-left text-foreground/50">
              <tr>
                <th className="py-2 pr-4">Дата</th><th className="py-2 pr-4">ФИО водителя</th><th className="py-2 pr-4">Номер заказа</th><th className="py-2 pr-4">Смена</th>
                <th className="py-2 pr-4 text-right">Сумма заказа</th><th className="py-2 pr-4 text-right">Наличные</th>
                <th className="py-2 pr-4 text-right">Безнал</th><th className="py-2 pr-4 text-right">Комиссии сервиса</th>
                <th className="py-2 pr-4 text-right">Комиссия парка</th><th className="py-2 pr-4 text-right">Иные удержания</th>
                <th className="py-2 text-right">Доход водителя</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((order) => (
                <tr key={order.id} onClick={() => openOrder(order)} className="cursor-pointer border-b border-foreground/10 hover:bg-foreground/5">
                  <td className="py-2 pr-4">{dateLabel(order.date)}</td><td className="py-2 pr-4">{order.driverName}</td>
                  <td className="py-2 pr-4 font-medium">{order.number}</td>
                  <td className="py-2 pr-4">{shiftLabel(order)}</td>
                  <td className="py-2 pr-4 text-right">{formatAdminPrice(order.orderAmount + order.tipAmount)}</td>
                  <td className="py-2 pr-4 text-right">{formatAdminPrice(order.cashAmount)}</td>
                  <td className="py-2 pr-4 text-right">{formatAdminPrice(order.cashlessAmount)}</td>
                  <td className="py-2 pr-4 text-right">{formatAdminPrice(order.serviceCommission + order.serviceVat)}</td>
                  <td className="py-2 pr-4 text-right">{formatAdminPrice(order.parkCommission)}</td>
                  <td className="py-2 pr-4 text-right">{formatAdminPrice(order.taxRetention + order.fuelDeduction + order.fineDeduction + order.repairDeduction)}</td>
                  <td className="py-2 text-right font-medium">{formatAdminPrice(income(order))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {filtered.length === 0 && <p className="py-8 text-center text-sm text-foreground/40">Заказов пока нет.</p>}
      </CrmTableScroll>

      {creating && (
        <Modal onClose={() => setCreating(false)} maxWidthClassName="max-w-3xl">
          <h2 className="text-lg font-semibold">Новый заказ вне Яндекс.Флот</h2>
          <form onSubmit={submit} className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className="text-sm text-foreground/60">Тип *</label>
                <select name="type" value={type} onChange={(e) => setType(e.target.value as TaxiOrderType)} className={inputClass}>
                  <option value="TAXI">Такси</option><option value="CARGO">Грузовой</option><option value="INTERNAL">Внутренняя логистика</option>
                </select>
              </div>
              <div><label className="text-sm text-foreground/60">Дата *</label><input name="date" type="date" required defaultValue={today()} className={inputClass} /></div>
              <div>
                <label className="text-sm text-foreground/60">ФИО водителя *</label>
                <select
                  name="driverId"
                  required
                  value={driverId}
                  onChange={(event) => {
                    const id = event.target.value;
                    setDriverId(id);
                    setDriverName(drivers.find((driver) => driver.id === id)?.name ?? "");
                  }}
                  className={inputClass}
                >
                  <option value="">Выберите водителя</option>
                  {drivers.map((driver) => (
                    <option key={driver.id} value={driver.id}>{driver.name}</option>
                  ))}
                </select>
                <input type="hidden" name="driverName" value={driverName} />
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="text-sm text-foreground/60">{type === "CARGO" ? "Адрес отправления" : "Адрес"}</label><input name="originAddress" className={inputClass} /></div>
              {(type === "CARGO" || type === "TAXI") && <div><label className="text-sm text-foreground/60">Адрес доставки</label><input name="destinationAddress" className={inputClass} /></div>}
            </div>
            {(type === "CARGO" || type === "TAXI") && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label className="text-sm text-foreground/60">Контактный телефон</label><input name="customerPhone" className={inputClass} /></div>
                {type === "CARGO" && <div><label className="text-sm text-foreground/60">Характеристика груза</label><input name="cargoDescription" className={inputClass} /></div>}
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              <div><label className="text-sm text-foreground/60">Стоимость заказа, ₽</label><input name="orderAmount" inputMode="decimal" className={inputClass} /></div>
              <div><label className="text-sm text-foreground/60">Чаевые, ₽</label><input name="tipAmount" inputMode="decimal" className={inputClass} /></div>
              <div><label className="text-sm text-foreground/60">Наличные, ₽</label><input name="cashAmount" inputMode="decimal" className={inputClass} /></div>
              <div><label className="text-sm text-foreground/60">Безнал, ₽</label><input name="cashlessAmount" inputMode="decimal" className={inputClass} /></div>
              {type !== "TAXI" && type !== "CARGO" && type !== "INTERNAL" && (
                <>
                  <div><label className="text-sm text-foreground/60">Комиссия сервиса, ₽</label><input name="serviceCommission" inputMode="decimal" className={inputClass} /></div>
                  <div><label className="text-sm text-foreground/60">НДС комиссии, ₽</label><input name="serviceVat" inputMode="decimal" className={inputClass} /></div>
                </>
              )}
              <div><label className="text-sm text-foreground/60">Комиссия парка, ₽</label><input name="parkCommission" inputMode="decimal" disabled={type === "INTERNAL"} className={inputClass} /></div>
              <div><label className="text-sm text-foreground/60">Удержание налогов, ₽</label><input name="taxRetention" inputMode="decimal" className={inputClass} /></div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div><label className="text-sm text-foreground/60">Начало работы</label><input name="workStartedAt" type="datetime-local" className={inputClass} /></div>
              <div><label className="text-sm text-foreground/60">Окончание работы</label><input name="workFinishedAt" type="datetime-local" className={inputClass} /></div>
            </div>
            <div><label className="text-sm text-foreground/60">Комментарий</label><textarea name="comment" rows={2} className={inputClass} /></div>
            {error && <p className="text-sm text-red-600">{error}</p>}
            <div className="flex justify-end"><button disabled={pending} className="rounded-md bg-green-600 px-5 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Сохраняем..." : "Сохранить"}</button></div>
          </form>
        </Modal>
      )}

      {selected && (
        <Modal onClose={() => setSelected(null)} maxWidthClassName="max-w-3xl">
          <h2 className="text-lg font-semibold">Заказ {selected.number}</h2>
          <div className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
            <p><span className="text-foreground/50">Тип:</span> {typeLabel[selected.type]}</p>
            <p><span className="text-foreground/50">Дата:</span> {dateLabel(selected.date)}</p>
            <p><span className="text-foreground/50">Водитель:</span> {selected.driverName}</p>
            <p><span className="text-foreground/50">Телефон:</span> {selected.customerPhone ?? "—"}</p>
            <p className="sm:col-span-2"><span className="text-foreground/50">Адрес отправления:</span> {selected.originAddress ?? "—"}</p>
            <p className="sm:col-span-2"><span className="text-foreground/50">Адрес доставки:</span> {selected.destinationAddress ?? "—"}</p>
            {selected.cargoDescription && <p className="sm:col-span-2"><span className="text-foreground/50">Характеристика груза:</span> {selected.cargoDescription}</p>}
            <p><span className="text-foreground/50">Сумма:</span> {formatAdminPrice(selected.orderAmount + selected.tipAmount)}</p>
            <p><span className="text-foreground/50">Доход водителя:</span> {formatAdminPrice(income(selected))}</p>
            {selected.type === "YANDEX" && (
              <div className="sm:col-span-2 rounded-md border border-foreground/10 p-3">
                <p className="mb-3 text-xs text-foreground/50">
                  API Яндекс.Флот не возвращает комиссии в карточке заказа. Укажите данные из отчёта Яндекс.Флот вручную.
                </p>
                <div className="grid gap-3 sm:grid-cols-4">
                  <label>Комиссия сервиса
                    <input value={serviceCommission} onChange={(e) => setServiceCommission(e.target.value)} inputMode="decimal" className={inputClass} />
                  </label>
                  <label>НДС комиссии
                    <input value={serviceVat} onChange={(e) => setServiceVat(e.target.value)} inputMode="decimal" className={inputClass} />
                  </label>
                  <label>Комиссия парка
                    <input value={parkCommission} onChange={(e) => setParkCommission(e.target.value)} inputMode="decimal" className={inputClass} />
                  </label>
                  <label>Удержание налогов
                    <input value={taxRetention} onChange={(e) => setTaxRetention(e.target.value)} inputMode="decimal" className={inputClass} />
                  </label>
                </div>
                {commissionError && <p className="mt-2 text-sm text-red-600">{commissionError}</p>}
                <button
                  type="button"
                  onClick={async () => {
                    setCommissionError(null);
                    const result = await saveTaxiOrderCommissions(selected.id, {
                      serviceCommission: toKopecks(serviceCommission),
                      serviceVat: toKopecks(serviceVat),
                      parkCommission: toKopecks(parkCommission),
                      taxRetention: toKopecks(taxRetention),
                    });
                    if (!result.ok) setCommissionError(result.error);
                    else {
                      setCommissionError(null);
                      router.refresh();
                    }
                  }}
                  className="mt-3 rounded-md bg-foreground px-4 py-2 text-sm font-medium text-background"
                >
                  Сохранить комиссии
                </button>
              </div>
            )}
            <p><span className="text-foreground/50">Заправка:</span> {formatAdminPrice(selected.fuelDeduction)}</p>
            <p><span className="text-foreground/50">Штрафы:</span> {formatAdminPrice(selected.fineDeduction)}</p>
            <p><span className="text-foreground/50">Ремонты:</span> {formatAdminPrice(selected.repairDeduction)}</p>
            {selected.comment && <p className="sm:col-span-2"><span className="text-foreground/50">Комментарий:</span> {selected.comment}</p>}
          </div>
          {selected.mapUrl && <a className="mt-4 block text-sm text-blue-600 underline" href={selected.mapUrl} target="_blank" rel="noreferrer">Карта маршрута</a>}
          {selected.fleetOrderUrl && <a className="mt-2 block text-sm text-blue-600 underline" href={selected.fleetOrderUrl} target="_blank" rel="noreferrer">Заказ в Яндекс.Флоте</a>}
        </Modal>
      )}
    </>
  );
}
