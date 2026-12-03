import { prisma } from "@/lib/prisma";
import { getMyAccess } from "@/lib/access-server";
import { CrmPage } from "@/components/admin/CrmTableFrame";
import { OrdersTable } from "@/components/admin/OrdersTable";

export default async function CrmOrdersPage({
  searchParams,
}: PageProps<"/admin/crm/orders">) {
  const query = await searchParams;
  const orderNumber = typeof query.orderNumber === "string" ? query.orderNumber : undefined;

  const [orders, logisticsSettings] = await Promise.all([
    prisma.order.findMany({
      include: {
        items: {
          include: {
            product: { select: { name: true, sku: true, stock: true, pricing: { select: { purchasePrice: true } } } },
            supplierOrderLines: {
              select: {
                price: true,
                quantity: true,
                deliveryDays: true,
                purchase: { select: { sentAt: true } },
                offer: { select: { inStock: true } },
                supplier: { select: { country: true, city: true } },
              },
              orderBy: { createdAt: "desc" },
            },
          },
          orderBy: { id: "asc" },
        },
      extraCosts: {
        select: { id: true, number: true, date: true, amount: true, kind: true, service: { select: { name: true } } },
        where: { status: { not: "Отменено" } },
        orderBy: { date: "asc" },
      },
      user: {
        select: {
          lastName: true,
          firstName: true,
          patronymic: true,
          login: true,
          company: { select: { name: true } },
        },
      },
      buyerCompany: { select: { name: true, contract: true, priceType: true, individualMarkup: true } },
    },
    orderBy: { createdAt: "desc" },
  }),
    prisma.logisticsSetting.findMany(),
  ]);

  const [me, siteSettings] = await Promise.all([
    getMyAccess(),
    prisma.siteSettings.findUnique({ where: { id: 1 }, select: { manualInputEnabled: true } }),
  ]);
  const staff = await prisma.user.findMany({
    where: { role: { notIn: ["CUSTOMER", "DRIVER"] } },
    select: { id: true, lastName: true, firstName: true, login: true },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
  });
  const employees = staff.map((u) => ({ id: u.id, name: [u.lastName, u.firstName].filter(Boolean).join(" ") || u.login }));

  const canEditPayment = ["OWNER", "ADMIN", "ACCOUNTANT"].includes(me?.role ?? "");

  return (
    <CrmPage>
      <OrdersTable
        orders={orders.map((order) => ({
          ...order,
          canEdit: me?.role === "OWNER" || order.managerId === me?.userId,
        }))}
        initialOrderNumber={orderNumber}
        canDelete={me?.role === "OWNER"}
        employees={employees}
        manualInputEnabled={me?.role === "OWNER" && siteSettings?.manualInputEnabled === true}
        canEditPayment={canEditPayment}
        logisticsSettings={logisticsSettings}
      />
    </CrmPage>
  );
}
