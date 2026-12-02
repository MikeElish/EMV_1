"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { cartKey, useCart } from "@/components/shop/CartProvider";
import { createOrder, quoteCheckout } from "@/actions/shop/checkout";
import { distributeByValue } from "@/lib/delivery-fee-distribution";
import { checkoutTermsText } from "@/lib/supply-terms";
import { getMyProfile } from "@/actions/shop/settings";
import { checkCustomerEmailExists, registerOrLoginCustomer } from "@/actions/shop/auth";
import { setMyNewsletter } from "@/actions/shop/newsletter";
import { NEWSLETTER_CONSENT } from "@/components/shop/NewsletterForms";
import { formatRub, formatRubPrecise, formatShopPrice } from "@/lib/money";
import { trackPurchase } from "@/lib/metrika";
import { digitsFromPhoneInput, formatRuPhone } from "@/lib/phone";
import { PERSONAL_DATA_CONSENT_URL } from "@/lib/legal-docs";
import { RU_CITIES } from "@/content/ru-cities";
import { DELLIN_TERMINALS } from "@/content/dellin-terminals";
import { SuggestField } from "@/components/SuggestField";
import { Modal } from "@/components/Modal";
import { EmailVerificationPanel } from "@/components/shop/EmailVerificationPanel";
import {
  DeliveryMethodSelect,
  DELIVERY_LABELS,
  type DeliveryMethod,
} from "@/components/shop/DeliveryMethodSelect";

// Remembers delivery + contact info from the shopper's last completed order
// on this browser, so the next checkout starts pre-filled instead of blank.
const CHECKOUT_INFO_KEY = "emv-shop-checkout-info";

type SavedCheckoutInfo = {
  deliveryMethod: DeliveryMethod | null;
  settlement: string;
  street: string;
  house: string;
  apartment: string;
  terminal: string;
  customerName: string;
  phoneDigits: string;
  customerEmail: string;
  deliveryPaidByRecipient: boolean;
};

// Maps the account's stored Prisma DeliveryMethod enum (uppercase) to this
// page's own lowercase string union.
const DELIVERY_METHOD_FROM_ACCOUNT: Record<string, DeliveryMethod> = {
  ADDRESS: "address",
  TERMINAL: "terminal",
  PICKUP: "pickup",
};

export default function CheckoutPage() {
  const router = useRouter();
  const { items, totalAmount, clear } = useCart();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [deliveryMethod, setDeliveryMethod] = useState<DeliveryMethod | null>(null);
  const [settlement, setSettlement] = useState("");
  const [street, setStreet] = useState("");
  const [house, setHouse] = useState("");
  const [apartment, setApartment] = useState("");
  const [terminal, setTerminal] = useState("");

  const [customerName, setCustomerName] = useState("");
  const [phoneDigits, setPhoneDigits] = useState("");
  const [phoneTouched, setPhoneTouched] = useState(false);
  const [customerEmail, setCustomerEmail] = useState("");
  const [consent, setConsent] = useState(false);
  // A private customer (not a client company's employee) agrees to the terms of supply.
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [termsOpen, setTermsOpen] = useState(false);
  const [companyName, setCompanyName] = useState<string | null>(null);
  // Delivery is paid by the recipient by default; unchecking adds a sender-paid logistics service.
  const [deliveryPaidByRecipient, setDeliveryPaidByRecipient] = useState(true);
  // What the lines «Под заказ» add (small order / minimum margin), per cart line.
  const [surcharges, setSurcharges] = useState<number[]>([]);
  // Off until ticked: an advertising consent can't be pre-checked.
  const [newsletter, setNewsletter] = useState(false);

  // Whether this browser is already signed in as a CRM Покупатель -- while
  // that's unknown (fetch still in flight) it's treated as false, so the
  // button briefly reads "Зарегистрироваться и заказать" before flipping.
  const [isCustomer, setIsCustomer] = useState(false);

  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [emailExists, setEmailExists] = useState(false);
  const [password, setPassword] = useState("");
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Set once signed in with an unconfirmed address: the order waits until
  // the 6-digit code from the letter is entered.
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [codeSendError, setCodeSendError] = useState<string | undefined>();
  const [authStep, setAuthStep] = useState<"password" | "code">("password");

  const surchargeTotal = surcharges.reduce((sum, x, n) => sum + x * (items[n]?.quantity ?? 0), 0);
  const deliveryFee =
    !deliveryPaidByRecipient && (deliveryMethod === "address" || deliveryMethod === "terminal")
      ? deliveryMethod === "terminal"
        ? 2500_00
        : 5000_00
      : 0;
  const deliveryShare = useMemo(() => {
    if (deliveryFee <= 0 || items.length === 0) return [];
    const distributed = distributeByValue(
      items.map((i) => ({ id: cartKey(i), quantity: i.quantity, priceSnapshot: i.price })),
      deliveryFee
    );
    const byId = new Map(distributed.map((d) => [d.itemId, d.priceSnapshot]));
    return items.map((item) => (byId.get(cartKey(item)) ?? item.price) - item.price);
  }, [items, deliveryFee]);
  const orderTotal = totalAmount + surchargeTotal + deliveryFee;
  // «в т.ч.»: the VAT inside the prices, not on top of them.
  const ndsAmount = Math.round((orderTotal * 22) / 122);
  const privateCustomer = !companyName;

  const cartSignature = items.map((i) => `${i.productId}:${i.offerId ?? ""}:${i.quantity}`).join(",");
  useEffect(() => {
    let cancelled = false;
    if (!items.length) return;
    quoteCheckout(items.map((i) => ({ productId: i.productId, offerId: i.offerId, quantity: i.quantity })))
      .then((quote) => {
        if (!cancelled) setSurcharges(quote.ok ? quote.surcharges : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartSignature]);

  useEffect(() => {
    let cancelled = false;

    let saved: Partial<SavedCheckoutInfo> = {};
    try {
      const raw = localStorage.getItem(CHECKOUT_INFO_KEY);
      if (raw) saved = JSON.parse(raw);
    } catch {
      // ignore malformed/unavailable storage
    }

    // Restore browser-only data after hydration to avoid server/client mismatches.
    /* eslint-disable react-hooks/set-state-in-effect */
    if (saved.customerName) setCustomerName(saved.customerName);
    if (saved.phoneDigits) {
      setPhoneDigits(saved.phoneDigits);
      setPhoneTouched(true);
    }
    if (saved.customerEmail) setCustomerEmail(saved.customerEmail);
    if (saved.deliveryPaidByRecipient !== undefined) setDeliveryPaidByRecipient(saved.deliveryPaidByRecipient);
    /* eslint-enable react-hooks/set-state-in-effect */

    // A signed-in customer's saved delivery defaults (from "Настройки") take
    // priority over this browser's last-order memory; fall back to the
    // latter only when the account has no defaults saved.
    getMyProfile().then((profile) => {
      if (cancelled) return;
      setIsCustomer(profile !== null);
      setCompanyName(profile?.companyName ?? null);
      if (profile && !profile.emailVerified) setUnverifiedEmail(profile.email);
      // A signed-in customer's own contact details win over the last order
      // typed on this browser (which may have been someone else's).
      if (profile) {
        const fullName = [profile.lastName, profile.firstName].filter(Boolean).join(" ");
        if (fullName) setCustomerName(fullName);
        if (profile.email) setCustomerEmail(profile.email);
        const accountPhone = profile.phone ? digitsFromPhoneInput(profile.phone) : "";
        if (accountPhone) {
          setPhoneDigits(accountPhone);
          setPhoneTouched(true);
        }
      }
      const accountMethod = profile?.deliveryMethod
        ? DELIVERY_METHOD_FROM_ACCOUNT[profile.deliveryMethod]
        : null;
      if (accountMethod) {
        setDeliveryMethod(accountMethod);
        setSettlement(profile?.settlement ?? "");
        setStreet(profile?.street ?? "");
        setHouse(profile?.house ?? "");
        setApartment(profile?.apartment ?? "");
        setTerminal(profile?.terminal ?? "");
        return;
      }
      if (saved.deliveryMethod) setDeliveryMethod(saved.deliveryMethod);
      if (saved.settlement) setSettlement(saved.settlement);
      if (saved.street) setStreet(saved.street);
      if (saved.house) setHouse(saved.house);
      if (saved.apartment) setApartment(saved.apartment);
      if (saved.terminal) setTerminal(saved.terminal);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  function handlePhoneChange(e: React.ChangeEvent<HTMLInputElement>) {
    const raw = e.target.value;
    if (raw.length === 0) {
      setPhoneDigits("");
      setPhoneTouched(false);
      return;
    }
    setPhoneTouched(true);
    setPhoneDigits(digitsFromPhoneInput(raw));
  }

  async function submitOrder() {
    const deliveryNoteLines = [`Способ доставки: ${DELIVERY_LABELS[deliveryMethod!]}`];
    deliveryNoteLines.push(`Доставка за счёт грузополучателя: ${deliveryPaidByRecipient ? "Да" : "Нет"}`);
    if (deliveryMethod === "address") {
      if (settlement.trim()) deliveryNoteLines.push(`Населённый пункт: ${settlement.trim()}`);
      if (street.trim()) deliveryNoteLines.push(`Улица: ${street.trim()}`);
      if (house.trim()) deliveryNoteLines.push(`Дом: ${house.trim()}`);
      if (apartment.trim()) deliveryNoteLines.push(`Офис/квартира: ${apartment.trim()}`);
    }
    if (deliveryMethod === "terminal") {
      if (terminal.trim()) deliveryNoteLines.push(`Терминал: ${terminal.trim()}`);
    }

    setSubmitting(true);
    const result = await createOrder({
      customerName,
      customerPhone: formatRuPhone(phoneDigits),
      customerEmail,
      deliveryNote: deliveryNoteLines.join("\n"),
      termsAccepted,
      deliveryPaidByRecipient,
      items: items.map((i) => ({
        productId: i.productId,
        offerId: i.offerId,
        quantity: i.quantity,
      })),
    });

    setSubmitting(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    // The shopper is signed in by now: the consent goes with their account.
    if (newsletter) await setMyNewsletter(true, "checkout").catch(() => {});

    try {
      const toSave: SavedCheckoutInfo = {
        deliveryMethod,
        settlement,
        street,
        house,
        apartment,
        terminal,
        customerName,
        phoneDigits,
        customerEmail,
        deliveryPaidByRecipient,
      };
      localStorage.setItem(CHECKOUT_INFO_KEY, JSON.stringify(toSave));
    } catch {
      // ignore storage write failures (private mode, quota, etc.)
    }

    trackPurchase(result.orderNumber, orderTotal, items);
    clear();
    // Order numbers contain a literal "/" (ДДММГГ/N); /shop/order/[...orderNumber]
    // is a catch-all route so this naturally lands as two segments.
    router.push(`/shop/order/${result.orderNumber}`);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (!deliveryMethod) {
      setError("Выберите способ доставки");
      return;
    }
    if (phoneDigits.length !== 10) {
      setError("Введите номер телефона полностью");
      return;
    }
    if (!isCustomer && !consent) {
      setError("Необходимо согласие на обработку персональных данных");
      return;
    }
    if (privateCustomer && !termsAccepted) {
      setError("Необходимо согласие с условиями поставки");
      return;
    }

    if (isCustomer && unverifiedEmail) {
      setAuthStep("code");
      setCodeSendError(undefined);
      setPasswordModalOpen(true);
      return;
    }

    if (!isCustomer) {
      // Not signed in yet -- the password modal handles registering or
      // logging the shopper in before the order itself is created.
      setSubmitting(true);
      const { exists } = await checkCustomerEmailExists(customerEmail);
      setSubmitting(false);
      setEmailExists(exists);
      setPassword("");
      setAuthError(null);
      setAuthStep("password");
      setPasswordModalOpen(true);
      return;
    }

    await submitOrder();
  }

  async function handlePasswordConfirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAuthError(null);
    setAuthSubmitting(true);
    const authResult = await registerOrLoginCustomer({
      email: customerEmail,
      password,
      personalDataConsent: consent,
    });
    setAuthSubmitting(false);

    if (!authResult.ok) {
      setAuthError(authResult.error);
      return;
    }

    setIsCustomer(true);
    if (!authResult.emailVerified) {
      setUnverifiedEmail(customerEmail.trim());
      setCodeSendError(authResult.sendError);
      setAuthStep("code");
      return;
    }
    setPasswordModalOpen(false);
    await submitOrder();
  }

  async function handleEmailVerified() {
    setUnverifiedEmail(null);
    setPasswordModalOpen(false);
    await submitOrder();
  }

  if (items.length === 0) {
    return (
      <section className="mx-auto max-w-2xl px-4 sm:px-6 py-16 text-center">
        <h1 className="text-2xl font-bold">Корзина пуста</h1>
        <Link href="/shop" className="mt-6 inline-block text-sm underline underline-offset-4">
          Перейти в каталог
        </Link>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-5xl px-4 sm:px-6 py-16">
      <h1 className="text-2xl font-bold">Оформление заказа</h1>

      <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-2">
        <div>
          <h2 className="text-lg font-semibold">Ваш заказ</h2>
          <div className="mt-3 rounded-lg border border-foreground/10 p-4 text-sm">
            {items.map((item, n) => (
              <div key={cartKey(item)} className="flex justify-between py-1">
                <span>
                  {item.name}
                  {item.offerLabel && <span className="text-xs text-foreground/50"> · {item.offerLabel}</span>} × {item.quantity}
                </span>
                <span>{formatShopPrice((item.price + (surcharges[n] ?? 0) + (deliveryShare[n] ?? 0)) * item.quantity)}</span>
              </div>
            ))}
            {surchargeTotal > 0 && (
              <div className="flex justify-between pt-1 text-foreground/60">
                <span>в т.ч. доплата за поставку позиций «Под заказ»</span>
                <span>{formatRub(surchargeTotal)}</span>
              </div>
            )}
            {deliveryFee > 0 && (
              <p className="pt-1 text-xs text-foreground/60">
                ВНИМАНИЕ! Финальная стоимость заказа может отличаться в зависимости от доставки.
              </p>
            )}
            <div className="mt-2 flex justify-between border-t border-foreground/10 pt-2 font-semibold">
              <span>Итого</span>
              <span>{formatRub(orderTotal)}</span>
            </div>
            <div className="flex justify-between pt-1 text-foreground/50">
              <span>в т.ч. НДС 22%</span>
              <span>{formatRubPrecise(ndsAmount)}</span>
            </div>
            {items.some((i) => i.price <= 0) && (
              <p className="pt-2 text-foreground/60">
                Позиции «По запросу» в сумму не входят: менеджер уточнит цену и пришлёт счёт.
              </p>
            )}
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <h2 className="text-lg font-semibold">Дополнительная информация</h2>

          <div className="mt-3 rounded-lg border border-foreground/10 p-4">
            <div className="flex items-center justify-between gap-3">
              <span className="text-sm font-medium">Информация по доставке</span>
              <DeliveryMethodSelect value={deliveryMethod} onChange={setDeliveryMethod} />
            </div>

            {(deliveryMethod === "address" || deliveryMethod === "terminal") && (
              <p className="mt-4 border-t border-foreground/10 pt-4 text-sm text-foreground/50">
                Доставка осуществляется силами транспортной компании «Деловые линии»
              </p>
            )}

            {deliveryMethod === "terminal" && (
              <div className="mt-3 flex items-center gap-3">
                <label className="w-32 shrink-0 text-sm text-foreground/60">
                  Выберите терминал
                </label>
                <SuggestField
                  value={terminal}
                  onChange={setTerminal}
                  allOptions={DELLIN_TERMINALS}
                  placeholder="Начните вводить адрес терминала"
                />
              </div>
            )}

            {deliveryMethod === "address" && (
              <div className="mt-3 space-y-3">
                <div className="flex items-center gap-3">
                  <label className="w-32 shrink-0 text-sm text-foreground/60">Адрес доставки</label>
                  <SuggestField
                    value={settlement}
                    onChange={setSettlement}
                    allOptions={RU_CITIES}
                    placeholder="Начните вводить населённый пункт"
                  />
                </div>

                {settlement.trim() && (
                  <div className="flex items-end gap-3">
                    <div className="flex-1">
                      <label htmlFor="street" className="text-sm text-foreground/60">
                        Улица
                      </label>
                      <input
                        id="street"
                        value={street}
                        onChange={(e) => setStreet(e.target.value)}
                        className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
                      />
                    </div>
                    <div className="w-24">
                      <label htmlFor="house" className="text-sm text-foreground/60">
                        Дом
                      </label>
                      <input
                        id="house"
                        value={house}
                        onChange={(e) => setHouse(e.target.value)}
                        className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
                      />
                    </div>
                    <div className="w-32">
                      <label htmlFor="apartment" className="text-sm text-foreground/60">
                        Офис/квартира
                      </label>
                      <input
                        id="apartment"
                        value={apartment}
                        onChange={(e) => setApartment(e.target.value)}
                        className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {(deliveryMethod === "address" || deliveryMethod === "terminal") && (
              <label className="mt-4 flex items-start gap-2 border-t border-foreground/10 pt-4 text-sm text-foreground/70">
                <input
                  type="checkbox"
                  checked={deliveryPaidByRecipient}
                  onChange={(e) => setDeliveryPaidByRecipient(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Доставка за счёт грузополучателя</span>
              </label>
            )}
          </div>

          <div className="mt-6 rounded-lg border border-foreground/10 p-4">
            <span className="text-sm font-medium">Контактная информация</span>

            <div className="mt-3 space-y-4">
              <div>
                <label htmlFor="customerName" className="text-sm text-foreground/60">
                  Имя/Фамилия *
                </label>
                <input
                  id="customerName"
                  required
                  minLength={2}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
                />
              </div>
              <div>
                <label htmlFor="customerPhone" className="text-sm text-foreground/60">
                  Телефон *
                </label>
                <input
                  id="customerPhone"
                  type="tel"
                  inputMode="numeric"
                  required
                  value={phoneTouched ? formatRuPhone(phoneDigits) : ""}
                  onChange={handlePhoneChange}
                  placeholder="+7 (___) ___-__-__"
                  className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
                />
              </div>
              <div>
                <label htmlFor="customerEmail" className="text-sm text-foreground/60">
                  E-mail *
                </label>
                <input
                  id="customerEmail"
                  type="email"
                  required
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  className="mt-1 w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
                />
              </div>

              {!isCustomer && (
                <label className="flex items-start gap-2 text-sm text-foreground/70">
                  <input
                    type="checkbox"
                    checked={consent}
                    onChange={(e) => setConsent(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Согласие на{" "}
                    <a
                      href={PERSONAL_DATA_CONSENT_URL}
                      target="_blank"
                      rel="noopener"
                      className="text-foreground underline underline-offset-4 hover:opacity-80"
                    >
                      обработку персональных данных
                    </a>
                  </span>
                </label>
              )}
              {privateCustomer && (
                <label className="flex items-start gap-2 text-sm text-foreground/70">
                  <input
                    type="checkbox"
                    checked={termsAccepted}
                    onChange={(e) => setTermsAccepted(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Согласие с{" "}
                    <button
                      type="button"
                      onClick={() => setTermsOpen(true)}
                      className="text-foreground underline underline-offset-4 hover:opacity-80"
                    >
                      условиями поставки
                    </button>{" "}
                    *
                  </span>
                </label>
              )}
              <label className="flex items-start gap-2 text-sm text-foreground/70">
                <input
                  type="checkbox"
                  checked={newsletter}
                  onChange={(e) => setNewsletter(e.target.checked)}
                  className="mt-0.5"
                />
                <span>{NEWSLETTER_CONSENT}</span>
              </label>
            </div>
          </div>

          {error && <p className="mt-4 text-sm text-red-600">{error}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="mt-6 w-full rounded-md bg-foreground px-6 py-3 font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            {submitting
              ? "Оформляем..."
              : isCustomer
                ? "Подтвердить заказ"
                : "Зарегистрироваться и заказать"}
          </button>
          <p className="mt-3 text-center text-xs text-foreground/40">
            Онлайн-оплата появится на следующем этапе — пока заказ передаётся менеджеру для
            подтверждения.
          </p>
        </form>
      </div>

      {termsOpen && (
        <Modal onClose={() => setTermsOpen(false)} maxWidthClassName="max-w-2xl">
          <h2 className="text-lg font-bold">Условия поставки</h2>
          <div className="mt-3 max-h-[60vh] space-y-2 overflow-y-auto pr-1 text-sm text-foreground/80">
            <p>Оплата заказа означает согласие с условиями поставки товара:</p>
            {checkoutTermsText(
              deliveryMethod === "address" ? "ADDRESS" : deliveryMethod === "terminal" ? "TERMINAL" : "PICKUP",
              deliveryMethod === "terminal"
                ? terminal.trim()
                : [settlement.trim(), street.trim(), house.trim() && `д. ${house.trim()}`, apartment.trim() && `оф./кв. ${apartment.trim()}`]
                    .filter(Boolean)
                    .join(", ")
            ).map((t) => (
              <p key={t}>{t}</p>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              setTermsAccepted(true);
              setTermsOpen(false);
            }}
            className="mt-4 w-full rounded-md bg-foreground px-6 py-2 font-medium text-background transition-opacity hover:opacity-90"
          >
            Согласен
          </button>
        </Modal>
      )}

      {passwordModalOpen && (
        <Modal onClose={() => setPasswordModalOpen(false)} maxWidthClassName="max-w-sm">
          {authStep === "code" && unverifiedEmail ? (
            <EmailVerificationPanel
              email={unverifiedEmail}
              sendError={codeSendError}
              autoFocus
              onVerified={handleEmailVerified}
            />
          ) : (
            <>
              <h2 className="text-lg font-bold">
                {emailExists ? "Введите пароль" : "Новый пароль"}
              </h2>
              <p className="mt-1 text-sm text-foreground/60">{customerEmail}</p>
              <form onSubmit={handlePasswordConfirm} className="mt-4 space-y-4">
                <input
                  type="password"
                  autoFocus
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-md border border-foreground/20 bg-transparent px-3 py-2 outline-none focus:border-foreground/50"
                />
                {authError && <p className="text-sm text-red-600">{authError}</p>}
                <button
                  type="submit"
                  disabled={authSubmitting}
                  className="w-full rounded-md bg-foreground px-6 py-2 font-medium text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                >
                  {authSubmitting ? "..." : "Продолжить"}
                </button>
              </form>
            </>
          )}
        </Modal>
      )}
    </section>
  );
}
