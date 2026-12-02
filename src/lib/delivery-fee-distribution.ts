type ValuedItem = {
  id: string;
  quantity: number;
  priceSnapshot: number;
  status?: string;
};

/**
 * Splits `amount` across active lines proportionally to each line's value
 * (priceSnapshot * quantity). The per-unit priceSnapshot of each line is
 * increased so that the line total grows by its share. Rounding errors are
 * absorbed by the largest line so the grand total stays exact.
 */
export function distributeByValue(
  items: ValuedItem[],
  amount: number
): { itemId: string; priceSnapshot: number }[] {
  const active = items.filter((i) => i.status !== "CANCELLED" && i.quantity > 0 && i.priceSnapshot > 0);
  const totalValue = active.reduce((sum, i) => sum + i.priceSnapshot * i.quantity, 0);
  if (totalValue === 0 || amount <= 0 || active.length === 0) return [];

  const multiplier = 1 + amount / totalValue;
  const result = active.map((item) => ({
    itemId: item.id,
    priceSnapshot: Math.round(item.priceSnapshot * multiplier),
  }));

  const actualValue = result.reduce((sum, r, idx) => sum + r.priceSnapshot * active[idx].quantity, 0);
  const expectedValue = totalValue + amount;
  const diff = actualValue - expectedValue;

  if (diff !== 0 && result.length > 0) {
    const largestIdx = active
      .map((item, idx) => ({ idx, value: item.priceSnapshot * item.quantity }))
      .sort((a, b) => b.value - a.value)[0].idx;
    result[largestIdx].priceSnapshot -= Math.round(diff / active[largestIdx].quantity);
  }

  return result;
}
