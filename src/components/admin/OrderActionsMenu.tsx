"use client";

import { useState } from "react";
import { DropdownMenu } from "@/components/DropdownMenu";
import { OrderDeleteButton } from "@/components/admin/OrderDeleteButton";
import { OrderCardModal } from "@/components/admin/OrderCardModal";
import { OrderRealizationModal } from "@/components/admin/OrderRealizationModal";
import { TaskCreateModal } from "@/components/admin/TaskCreateModal";
import type { OrderRow } from "@/components/admin/OrdersTable";

export function OrderActionsMenu({
  order,
  itemId,
  managerName,
  onLogistics,
  onEdit,
  onDone,
  canDelete = false,
}: OrderActionsMenuProps) {
  const [showCard, setShowCard] = useState(false);
  const [taskOpen, setTaskOpen] = useState(false);
  const [realizationOpen, setRealizationOpen] = useState(false);

  const active = order.status !== "DONE" && order.status !== "CANCELLED";
  const hasReadyToShip = order.items.some((i) => i.status === "READY_TO_SHIP" && !i.cancelled);

  return (
    <>
      <DropdownMenu
        label="Действие"
        buttonClassName="rounded-md border border-foreground/20 bg-foreground/5 px-2 py-1 text-xs transition-opacity hover:opacity-80"
      >
        {(close) => (
          <>
            {onEdit && (
              <button
                type="button"
                onClick={() => {
                  close();
                  onEdit();
                }}
                className="block w-full px-3 py-2 text-left hover:bg-foreground/5"
              >
                Редактировать
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                close();
                onLogistics();
              }}
              className="block w-full px-3 py-2 text-left hover:bg-foreground/5"
            >
              Логистика
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                setShowCard(true);
              }}
              className="block w-full px-3 py-2 text-left hover:bg-foreground/5"
            >
              Карточка
            </button>
            <button
              type="button"
              onClick={() => {
                close();
                setTaskOpen(true);
              }}
              className="block w-full px-3 py-2 text-left hover:bg-foreground/5"
            >
              Задача
            </button>
            {active && hasReadyToShip && (
              <button
                type="button"
                onClick={() => {
                  close();
                  setRealizationOpen(true);
                }}
                className="block w-full px-3 py-2 text-left hover:bg-foreground/5"
              >
                Реализация
              </button>
            )}
            {canDelete && (
              <OrderDeleteButton
                orderId={order.id}
                orderNumber={order.orderNumber}
                itemId={itemId}
                lines={order.items.length}
                variant="menu"
              />
            )}
          </>
        )}
      </DropdownMenu>

      {showCard && <OrderCardModal order={order} managerName={managerName} onClose={() => setShowCard(false)} />}
      {taskOpen && (
        <TaskCreateModal
          source={{ basis: "CUSTOMER_ORDER", sourceType: "ORDER", sourceId: order.id, sourceNumber: order.orderNumber }}
          onClose={() => setTaskOpen(false)}
          onCreated={() => setTaskOpen(false)}
        />
      )}
      {realizationOpen && (
        <OrderRealizationModal
          order={order}
          onClose={() => setRealizationOpen(false)}
          onDone={(message) => {
            setRealizationOpen(false);
            onDone?.(message);
          }}
        />
      )}
    </>
  );
}

interface OrderActionsMenuProps {
  order: OrderRow;
  itemId?: string;
  managerName: string;
  onLogistics: () => void;
  onEdit?: () => void;
  onDone?: (message: string) => void;
  canDelete?: boolean;
}
