import type { DeliveryMethod } from "@prisma/client";

export const DELIVERY_METHOD_LABELS: Record<DeliveryMethod, string> = {
  ADDRESS: "До адреса",
  TERMINAL: "До терминала",
  PICKUP: "Самовывоз",
};

export const DELIVERY_METHODS = Object.keys(DELIVERY_METHOD_LABELS) as DeliveryMethod[];

const NOTE_FIELD_PATTERNS = {
  settlement: /Населённый пункт: ([^\n]+)/,
  street: /Улица: ([^\n]+)/,
  house: /Дом: ([^\n]+)/,
  apartment: /Офис\/квартира: ([^\n]+)/,
  terminal: /Терминал: ([^\n]+)/,
};

/** The checkout forms write «Способ доставки: …» as the first line of the delivery note. */
export function deliveryMethodFromNote(note: string | null | undefined): DeliveryMethod | null {
  const match = note?.match(/Способ доставки: ([^\n]+)/);
  if (!match) return null;
  const label = match[1].trim();
  return DELIVERY_METHODS.find((m) => DELIVERY_METHOD_LABELS[m] === label) ?? null;
}

function capture(note: string | null | undefined, pattern: RegExp): string {
  return note?.match(pattern)?.[1]?.trim() ?? "";
}

export function parseDeliveryNote(note: string | null | undefined) {
  return {
    method: deliveryMethodFromNote(note),
    settlement: capture(note, NOTE_FIELD_PATTERNS.settlement),
    street: capture(note, NOTE_FIELD_PATTERNS.street),
    house: capture(note, NOTE_FIELD_PATTERNS.house),
    apartment: capture(note, NOTE_FIELD_PATTERNS.apartment),
    terminal: capture(note, NOTE_FIELD_PATTERNS.terminal),
  };
}
