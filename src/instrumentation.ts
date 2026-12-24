export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // The server has no IPv6 route; prefer IPv4 so mail (IMAP/SMTP) and
    // external APIs don't try unreachable AAAA records first.
    const { setDefaultResultOrder } = await import("node:dns");
    setDefaultResultOrder("ipv4first");

    // Summary letters about changed order lines, every 5 minutes.
    const { startLineStatusDigestTimer } = await import("@/lib/order-notifications");
    startLineStatusDigestTimer();
    // Почта: «Правила обработки писем» for new letters, every minute.
    const { startMailRulesTimer } = await import("@/lib/mail/rules");
    startMailRulesTimer();
    // Почта: counters and the first pages kept ready, every 3 minutes.
    const { startMailWarmTimer } = await import("@/lib/mail/warm");
    startMailWarmTimer();
    // Наличие товаров из остатков 1С, at 06:00 and 18:00 Moscow time.
    const { startOneCStockTimer } = await import("@/lib/onec-stock");
    startOneCStockTimer();
    // Проценка: read replies and update summaries; supplier messages are only sent after confirmation.
    const { startPriceRequestTimer } = await import("@/lib/price-requests");
    startPriceRequestTimer();
    // Банки: Точка's statement at 10:00, 14:00 and 20:00 Moscow time.
    const { startBankTimer } = await import("@/lib/banks");
    startBankTimer();
    // Заказ поставщику: read incoming invoices only; never send supplier mail in the background.
    const { startSupplierPurchaseTimer } = await import("@/lib/supplier-purchases");
    startSupplierPurchaseTimer();
    // Оплата по СБП and чеки АТОЛ: pending ones looked up every 2 minutes.
    const { startSbpTimer } = await import("@/lib/sbp");
    startSbpTimer();
    // Яндекс.Флот: check completed orders every hour.
    const { startYandexFleetSyncTimer } = await import("@/lib/yandex-fleet-orders");
    startYandexFleetSyncTimer();
  }
}
