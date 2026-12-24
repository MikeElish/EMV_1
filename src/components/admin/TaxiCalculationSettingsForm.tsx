"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { saveTaxiCalculationSettings } from "@/actions/admin/taxi-calculation-settings";

const inputClass =
  "mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 text-sm outline-none focus:border-foreground/50";

export function TaxiCalculationSettingsForm({
  initial,
}: {
  initial: {
    fuelRetentionPercent: number;
    taxiServicePercent: number;
    cargoServicePercent: number;
    serviceVatPercent: number;
    taxiParkOrderPercent: number;
    taxiParkProfitPercent: number;
    cargoParkOrderPercent: number;
    cargoParkProfitPercent: number;
    firstShiftFrom: string;
    firstShiftTo: string;
    secondShiftFrom: string;
    secondShiftTo: string;
    updatedAt: string;
  } | null;
}) {
  const router = useRouter();
  const [fuel, setFuel] = useState(initial?.fuelRetentionPercent ?? 50);
  const [taxiService, setTaxiService] = useState(initial?.taxiServicePercent ?? 20);
  const [cargoService, setCargoService] = useState(initial?.cargoServicePercent ?? 20.03);
  const [serviceVat, setServiceVat] = useState(initial?.serviceVatPercent ?? 4.4);
  const [service, setService] = useState<"TAXI" | "CARGO">("TAXI");
  const [taxiParkOrder, setTaxiParkOrder] = useState(initial?.taxiParkOrderPercent ?? 50);
  const [taxiParkProfit, setTaxiParkProfit] = useState(initial?.taxiParkProfitPercent ?? 50);
  const [cargoParkOrder, setCargoParkOrder] = useState(initial?.cargoParkOrderPercent ?? 50);
  const [cargoParkProfit, setCargoParkProfit] = useState(initial?.cargoParkProfitPercent ?? 50);
  const [firstFrom, setFirstFrom] = useState(initial?.firstShiftFrom ?? "10:00");
  const [firstTo, setFirstTo] = useState(initial?.firstShiftTo ?? "22:00");
  const [secondFrom, setSecondFrom] = useState(initial?.secondShiftFrom ?? "22:00");
  const [secondTo, setSecondTo] = useState(initial?.secondShiftTo ?? "10:00");
  const [saving, setSaving] = useState(false);
  const [result, setResult] = useState<string | null>(null);

  function syncProfitFromOrder(commission: number, vat: number) {
    const profitBase = Math.max(0, 100 - commission - vat);
    if (service === "CARGO") {
      setCargoParkProfit(profitBase > 0 ? Math.round((cargoParkOrder * 100 / profitBase) * 100) / 100 : 0);
    } else {
      setTaxiParkProfit(profitBase > 0 ? Math.round((taxiParkOrder * 100 / profitBase) * 100) / 100 : 0);
    }
  }

  function fromOrder(value: number) {
    const commission = service === "CARGO" ? cargoService : taxiService;
    const profitBase = Math.max(0, 100 - commission - serviceVat);
    const profit = profitBase > 0 ? Math.round((value * 100 / profitBase) * 100) / 100 : 0;
    if (service === "CARGO") {
      setCargoParkOrder(value);
      setCargoParkProfit(profit);
    } else {
      setTaxiParkOrder(value);
      setTaxiParkProfit(profit);
    }
  }

  function fromProfit(value: number) {
    const commission = service === "CARGO" ? cargoService : taxiService;
    const profitBase = Math.max(0, 100 - commission - serviceVat);
    const order = Math.round(value * profitBase) / 100;
    if (service === "CARGO") {
      setCargoParkProfit(value);
      setCargoParkOrder(order);
    } else {
      setTaxiParkProfit(value);
      setTaxiParkOrder(order);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setResult(null);
    const saved = await saveTaxiCalculationSettings({
      fuelRetentionPercent: fuel,
      taxiServicePercent: taxiService,
      cargoServicePercent: cargoService,
      serviceVatPercent: serviceVat,
      taxiParkOrderPercent: taxiParkOrder,
      taxiParkProfitPercent: taxiParkProfit,
      cargoParkOrderPercent: cargoParkOrder,
      cargoParkProfitPercent: cargoParkProfit,
      firstShiftFrom: firstFrom,
      firstShiftTo: firstTo,
      secondShiftFrom: secondFrom,
      secondShiftTo: secondTo,
    });
    setSaving(false);
    setResult(saved.ok ? saved.message : saved.error);
    if (saved.ok) router.refresh();
  }

  return (
    <div className="max-w-2xl">
      <h1 className="text-lg font-semibold">Условия расчёта</h1>
      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <label className="block max-w-xs">Удержание за заправку, %
          <input type="number" min={0} max={100} step="0.01" value={fuel} onChange={(e) => setFuel(Number(e.target.value))} className={inputClass} />
        </label>
        <div className="grid gap-3 sm:grid-cols-5">
          <label>Сервис
            <select value={service} onChange={(e) => setService(e.target.value as "TAXI" | "CARGO")} className={inputClass}>
              <option value="TAXI">Такси</option>
              <option value="CARGO">Грузовой</option>
            </select>
          </label>
          <label>Комиссия сервиса, %
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={service === "CARGO" ? cargoService : taxiService}
              onChange={(e) => {
                const value = Number(e.target.value);
                if (service === "CARGO") {
                  setCargoService(value);
                  syncProfitFromOrder(value, serviceVat);
                } else {
                  setTaxiService(value);
                  syncProfitFromOrder(value, serviceVat);
                }
              }}
              className={inputClass}
            />
          </label>
          <label>НДС комиссии, %
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={serviceVat}
              onChange={(e) => {
                const value = Number(e.target.value);
                setServiceVat(value);
                syncProfitFromOrder(service === "CARGO" ? cargoService : taxiService, value);
              }}
              className={inputClass}
            />
          </label>
          <label>Комиссия парка, % от заказа
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={service === "CARGO" ? cargoParkOrder : taxiParkOrder}
              onChange={(e) => fromOrder(Number(e.target.value))}
              className={inputClass}
            />
          </label>
          <label>Комиссия парка, % от прибыли
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              value={service === "CARGO" ? cargoParkProfit : taxiParkProfit}
              onChange={(e) => fromProfit(Number(e.target.value))}
              className={inputClass}
            />
          </label>
        </div>
        <div className="border-t border-foreground/10 pt-4">
          <h2 className="mb-3 text-sm font-medium">Учёт работы</h2>
          <div className="grid gap-3 sm:grid-cols-4">
            <label>1 смена с
              <input type="time" value={firstFrom} onChange={(e) => setFirstFrom(e.target.value)} className={inputClass} />
            </label>
            <label>1 смена до
              <input type="time" value={firstTo} onChange={(e) => setFirstTo(e.target.value)} className={inputClass} />
            </label>
            <label>2 смена с
              <input type="time" value={secondFrom} onChange={(e) => setSecondFrom(e.target.value)} className={inputClass} />
            </label>
            <label>2 смена до
              <input type="time" value={secondTo} onChange={(e) => setSecondTo(e.target.value)} className={inputClass} />
            </label>
          </div>
        </div>
        {result && <p className="text-sm text-green-600">{result}</p>}
        <button disabled={saving} className="rounded-md bg-foreground px-5 py-2 text-sm font-medium text-background disabled:opacity-50">
          {saving ? "Сохраняем..." : "Сохранить"}
        </button>
      </form>
    </div>
  );
}
