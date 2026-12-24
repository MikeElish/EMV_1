"use client";

import { useMemo, useState, useTransition, type FormEvent } from "react";
import { TaxiShiftStatus, TaxiShiftType, VehicleStatus } from "@prisma/client";
import { Modal } from "@/components/Modal";
import { saveTaxiShift, deleteTaxiShift, applyTaxiShiftToFleet, unbindTaxiShiftFromFleet } from "@/actions/admin/taxi-shifts";
import { DeleteButton } from "@/components/admin/DeleteButton";
import { useRouter } from "next/navigation";

export type TaxiShiftRow = {
  id: string;
  date: string;
  type: TaxiShiftType;
  status: TaxiShiftStatus;
  vehicleId: string;
  vehicleName: string;
  driverId: string;
  driverName: string;
  startAt: string;
  endAt: string;
  comment: string | null;
};

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const inputClass = "mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 text-sm outline-none";

function dayKey(date: Date) {
  return date.toLocaleDateString("sv-SE", { timeZone: "Europe/Moscow" });
}

function moscowDateTime(value: string) {
  return new Date(value).toLocaleString("ru-RU", { timeZone: "Europe/Moscow", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function TaxiScheduleClient({
  shifts,
  drivers,
  vehicles,
  repairs,
}: {
  shifts: TaxiShiftRow[];
  drivers: { id: string; name: string }[];
  vehicles: { id: string; name: string; status: VehicleStatus }[];
  repairs: { vehicleId: string; date: string }[];
}) {
  const router = useRouter();
  const [month, setMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [vehicleFilter, setVehicleFilter] = useState("");
  const [driverFilter, setDriverFilter] = useState("");
  const [selected, setSelected] = useState<TaxiShiftRow | null>(null);
  const [creatingDate, setCreatingDate] = useState<string | null>(null);

  const filteredShifts = useMemo(
    () => shifts.filter((shift) => (!vehicleFilter || shift.vehicleId === vehicleFilter) && (!driverFilter || shift.driverId === driverFilter)),
    [shifts, vehicleFilter, driverFilter]
  );

  const calendarDays = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1);
    const start = new Date(first.getFullYear(), first.getMonth(), 1 - ((first.getDay() + 6) % 7));
    return Array.from({ length: 42 }, (_, index) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + index));
  }, [month]);

  function repairOnDay(vehicleId: string, date: Date) {
    const key = dayKey(date);
    return repairs.some((repair) => repair.vehicleId === vehicleId && dayKey(new Date(repair.date)) === key);
  }

  function shiftStatusClass(date: Date, type: TaxiShiftType) {
    const key = dayKey(date);
    const shift = filteredShifts.find((item) =>
      dayKey(new Date(item.date)) === key &&
      (item.type === type || item.type === "FREE")
    );
    if (!shift) return "";
    if (repairOnDay(shift.vehicleId, date) || vehicles.find((vehicle) => vehicle.id === shift.vehicleId)?.status === "IN_REPAIR") {
      return "bg-[repeating-linear-gradient(135deg,rgba(234,179,8,.30)_0,rgba(234,179,8,.30)_5px,transparent_5px,transparent_10px)]";
    }
    if (shift.status === "WORKED") return "bg-green-600/30";
    if (shift.status === "ABSENT") return "bg-red-600/30";
    if (shift.status === "PLANNED") return "bg-yellow-400/35";
    return "";
  }

  function openCreate(date: Date) {
    setCreatingDate(dayKey(date));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-foreground/10 p-3">
        <div>
          <label className="text-xs text-foreground/50">Фильтр по ТС</label>
          <select value={vehicleFilter} onChange={(e) => setVehicleFilter(e.target.value)} className={inputClass} aria-label="Фильтр по ТС">
            <option value="">Все ТС</option>
            {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id}>{vehicle.name}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-foreground/50">Фильтр по водителю</label>
          <select value={driverFilter} onChange={(e) => setDriverFilter(e.target.value)} className={inputClass} aria-label="Фильтр по водителю">
            <option value="">Все водители</option>
            {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
          </select>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="rounded-lg border border-foreground/10 p-4">
          <div className="mb-3 flex items-center justify-between">
            <button type="button" onClick={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() - 1, 1))}>←</button>
            <span className="text-sm font-medium capitalize">{month.toLocaleString("ru-RU", { month: "long", year: "numeric" })}</span>
            <button type="button" onClick={() => setMonth((value) => new Date(value.getFullYear(), value.getMonth() + 1, 1))}>→</button>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-xs text-foreground/50">
            {WEEKDAYS.map((day) => <div key={day}>{day}</div>)}
          </div>
          <div className="mt-1 grid grid-cols-7 gap-1">
            {calendarDays.map((date, index) => (
              <button
                key={index}
                type="button"
                onClick={() => openCreate(date)}
                className={`relative aspect-square overflow-hidden rounded-md border border-foreground/10 text-xs hover:border-foreground/40 ${date.getMonth() === month.getMonth() ? "" : "text-foreground/30"}`}
              >
                <span className={`absolute inset-x-0 top-0 h-1/2 border-b border-foreground/20 ${shiftStatusClass(date, "FIRST")}`} />
                <span className={`absolute inset-x-0 bottom-0 h-1/2 ${shiftStatusClass(date, "SECOND")}`} />
                <span className="relative z-10 flex h-full items-center justify-center">{date.getDate()}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-foreground/10 p-4 lg:col-span-2">
          <div className="mb-3 flex flex-wrap items-end gap-3">
            <h2 className="mr-auto text-sm font-medium">График смен</h2>
          </div>
          <div className="overflow-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-foreground/50">
                <tr>
                  <th className="py-2 pr-3">Дата</th>
                  <th className="py-2 pr-3">Смена</th>
                  <th className="py-2 pr-3">Водитель</th>
                  <th className="py-2 pr-3">ТС</th>
                  <th className="py-2 pr-3">Время</th>
                  <th className="py-2">Статус</th>
                </tr>
              </thead>
              <tbody>
                {filteredShifts.map((shift) => (
                  <tr key={shift.id} onClick={() => setSelected(shift)} className="cursor-pointer border-t border-foreground/10 hover:bg-foreground/5">
                    <td className="py-2 pr-3">{new Date(shift.date).toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" })}</td>
                    <td className="py-2 pr-3">{shift.type === "FIRST" ? "1 смена" : shift.type === "SECOND" ? "2 смена" : "Свободная"}</td>
                    <td className="py-2 pr-3">{shift.driverName}</td>
                    <td className="py-2 pr-3">{shift.vehicleName}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">{moscowDateTime(shift.startAt)} — {moscowDateTime(shift.endAt)}</td>
                    <td className="py-2">{shift.status === "WORKED" ? "Вышел" : shift.status === "ABSENT" ? "Не вышел" : shift.status === "CANCELLED" ? "Отменена" : "Запланирована"}</td>
                  </tr>
                ))}
                {filteredShifts.length === 0 && <tr><td colSpan={6} className="py-6 text-center text-foreground/40">Смен нет</td></tr>}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      {(creatingDate || selected) && (
        <ShiftModal
          date={creatingDate ?? dayKey(new Date(selected!.date))}
          shift={selected}
          drivers={drivers}
          vehicles={vehicles}
          onClose={() => { setCreatingDate(null); setSelected(null); }}
          onSaved={() => { setCreatingDate(null); setSelected(null); router.refresh(); }}
        />
      )}
    </div>
  );
}

function ShiftModal({
  date,
  shift,
  drivers,
  vehicles,
  onClose,
  onSaved,
}: {
  date: string;
  shift: TaxiShiftRow | null;
  drivers: { id: string; name: string }[];
  vehicles: { id: string; name: string; status: VehicleStatus }[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [driverId, setDriverId] = useState(shift?.driverId ?? "");
  const [vehicleId, setVehicleId] = useState(shift?.vehicleId ?? "");
  const [type, setType] = useState<TaxiShiftType>(shift?.type ?? "FIRST");
  const [status, setStatus] = useState<TaxiShiftStatus>(shift?.status ?? "PLANNED");
  const [comment, setComment] = useState(shift?.comment ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await saveTaxiShift({
        id: shift?.id,
        date,
        type,
        status,
        vehicleId,
        driverId,
        comment,
      });
      if (!result.ok) setError(result.error);
      else onSaved();
    });
  }

  return (
    <Modal onClose={onClose} maxWidthClassName="max-w-xl">
      <h2 className="text-lg font-semibold">{shift ? "Редактирование смены" : "Новая смена"}</h2>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Дата<input type="date" value={date} disabled className={inputClass} /></label>
          <label>Смена
            <select value={type} onChange={(e) => setType(e.target.value as TaxiShiftType)} className={inputClass}>
              <option value="FIRST">1 смена</option>
              <option value="SECOND">2 смена</option>
              <option value="FREE">Свободная</option>
            </select>
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>Водитель
            <select value={driverId} onChange={(e) => setDriverId(e.target.value)} required className={inputClass}>
              <option value="">Выберите</option>
              {drivers.map((driver) => <option key={driver.id} value={driver.id}>{driver.name}</option>)}
            </select>
          </label>
          <label>ТС
            <select value={vehicleId} onChange={(e) => setVehicleId(e.target.value)} required className={inputClass}>
              <option value="">Выберите</option>
              {vehicles.map((vehicle) => <option key={vehicle.id} value={vehicle.id} disabled={vehicle.status === "IN_REPAIR"}>{vehicle.name}{vehicle.status === "IN_REPAIR" ? " · в ремонте" : ""}</option>)}
            </select>
          </label>
        </div>
        <label>Статус
          <select value={status} onChange={(e) => setStatus(e.target.value as TaxiShiftStatus)} className={inputClass}>
            <option value="PLANNED">Запланирована</option>
            <option value="WORKED">Вышел на работу</option>
            <option value="ABSENT">Не вышел</option>
            <option value="CANCELLED">Отменена</option>
          </select>
        </label>
        <label>Комментарий<textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} className={inputClass} /></label>
        {error && <p className="text-sm text-red-600">{error}</p>}
        <div className="flex items-center gap-3">
          <button disabled={pending} className="rounded-md bg-green-600 px-5 py-2 text-sm font-medium text-white disabled:opacity-50">{pending ? "Сохраняем..." : "Сохранить"}</button>
          {shift && <DeleteButton action={async () => { const result = await deleteTaxiShift(shift.id); if (result.ok) onSaved(); return result; }} confirmText="Удалить смену?" />}
          {shift && (
            <>
              <button
                type="button"
                onClick={async () => {
                  setError(null);
                  const result = await applyTaxiShiftToFleet(shift.id);
                  if (!result.ok) setError(result.error);
                  else {
                    setError(null);
                    onSaved();
                  }
                }}
                className="rounded-md border border-green-600 px-3 py-2 text-sm text-green-700"
              >
                Закрепить во Флоте
              </button>
              <button
                type="button"
                onClick={async () => {
                  setError(null);
                  const result = await unbindTaxiShiftFromFleet(shift.id);
                  if (!result.ok) setError(result.error);
                  else onSaved();
                }}
                className="rounded-md border border-red-600 px-3 py-2 text-sm text-red-700"
              >
                Отвязать во Флоте
              </button>
            </>
          )}
        </div>
      </form>
    </Modal>
  );
}
