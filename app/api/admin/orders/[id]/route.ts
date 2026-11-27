import { NextRequest, NextResponse } from "next/server";
import {
  CustomerDataStatus,
  FulfillmentType,
  OrderSource,
} from "@/app/generated/prisma/client";
import {
  canManuallyMarkCarrierAsShipped,
  isCarrierShippingStatusLocked,
} from "@/lib/fulfillment/shipping-status-policy";
import { deliveredAtOnStatusChange } from "@/lib/orders/delivered-at";
import { prisma } from "@/lib/prisma";
import { requireAdminApi } from "@/lib/require-admin-api";
import {
  ADDRESS_COMPLEMENT_MAX_LENGTH,
  ADDRESS_NUMBER_MAX_LENGTH,
  CUSTOMER_NAME_MAX_LENGTH,
  isCustomerContactAddressComplete,
  isCustomerNamePhoneComplete,
} from "@/lib/admin-sale/customer-form-complete";
import { cpfValidationError } from "@/lib/validation/cpf";

const VALID_SHIPPING_STATUSES = [
  "to_pack",
  "packed",
  "shipped",
  "delivered",
  "cancelled",
] as const;

function asOptionalString(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const gate = await requireAdminApi();
  if (gate instanceof NextResponse) return gate;

  const { id } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON inválido." }, { status: 400 });
  }

  const b = body as Record<string, unknown>;
  const updates: Record<string, unknown> = {};

  if ("shippingStatus" in b) {
    const s = b.shippingStatus;
    if (!VALID_SHIPPING_STATUSES.includes(s as (typeof VALID_SHIPPING_STATUSES)[number])) {
      return NextResponse.json(
        { error: `shippingStatus inválido. Use: ${VALID_SHIPPING_STATUSES.join(", ")}` },
        { status: 400 }
      );
    }

    const order = await prisma.order.findUnique({
      where: { id },
      select: {
        fulfillmentType: true,
        shippingStatus: true,
        trackingCode: true,
        deliveredAt: true,
      },
    });
    if (!order) {
      return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    }

    if (isCarrierShippingStatusLocked(order)) {
      return NextResponse.json(
        {
          error:
            "Status de envio bloqueado: enviado e entregue são atualizados pelo Melhor Envio.",
        },
        { status: 400 }
      );
    }

    if (
      order.fulfillmentType === FulfillmentType.CARRIER &&
      (s === "shipped" || s === "delivered")
    ) {
      const allowManualShipped =
        s === "shipped" &&
        canManuallyMarkCarrierAsShipped({
          fulfillmentType: order.fulfillmentType,
          shippingStatus: order.shippingStatus,
          trackingCode: order.trackingCode,
        });

      if (!allowManualShipped) {
        return NextResponse.json(
          {
            error:
              s === "delivered"
                ? "Pedidos com transportadora passam para entregue pelo Melhor Envio."
                : "Só é possível marcar como enviado manualmente quando já houver código de rastreio.",
          },
          { status: 400 }
        );
      }
    }

    const shippingStatus = s as (typeof VALID_SHIPPING_STATUSES)[number];
    updates.shippingStatus = shippingStatus;
    Object.assign(
      updates,
      deliveredAtOnStatusChange({
        currentDeliveredAt: order.deliveredAt,
        nextShippingStatus: shippingStatus,
      })
    );
  }

  if ("labelUrl" in b && typeof b.labelUrl === "string") {
    updates.labelUrl = b.labelUrl.trim() || null;
  }

  if ("superfreteShipmentId" in b && typeof b.superfreteShipmentId === "string") {
    updates.superfreteShipmentId = b.superfreteShipmentId.trim() || null;
  }

  const isCustomerUpdate =
    "recipientName" in b ||
    "phone" in b ||
    "cpf" in b ||
    "destinationCep" in b ||
    "addressStreet" in b ||
    "addressNumber" in b ||
    "addressNeighborhood" in b ||
    "addressCity" in b ||
    "addressState" in b;

  const recipientName = asOptionalString(b.recipientName);
  if (recipientName !== undefined) {
    if (recipientName && recipientName.length > CUSTOMER_NAME_MAX_LENGTH) {
      return NextResponse.json(
        { error: `Nome: no máximo ${CUSTOMER_NAME_MAX_LENGTH} caracteres.` },
        { status: 400 }
      );
    }
    updates.recipientName = recipientName;
  }

  if ("email" in b) {
    if (b.email !== null && typeof b.email !== "string") {
      return NextResponse.json({ error: "E-mail inválido." }, { status: 400 });
    }
    const email = typeof b.email === "string" ? b.email.trim().toLowerCase() : "";
    if (email && (!email.includes("@") || !email.includes("."))) {
      return NextResponse.json({ error: "Informe um e-mail válido." }, { status: 400 });
    }
    updates.email = email || null;
  }

  const phone = asOptionalString(b.phone);
  if (phone !== undefined) {
    if (phone && onlyDigits(phone).length < 10) {
      return NextResponse.json({ error: "Informe um telefone válido." }, { status: 400 });
    }
    updates.phone = phone ? onlyDigits(phone) : null;
  }

  const cpf = asOptionalString(b.cpf);
  if (cpf !== undefined) {
    if (cpf) {
      const cpfError = cpfValidationError(cpf);
      if (cpfError) {
        return NextResponse.json({ error: cpfError }, { status: 400 });
      }
      updates.cpf = onlyDigits(cpf);
    } else {
      updates.cpf = null;
    }
  }

  const destinationCep = asOptionalString(b.destinationCep);
  if (destinationCep !== undefined) {
    const cepDigits = destinationCep ? onlyDigits(destinationCep) : "";
    if (cepDigits && cepDigits.length !== 8) {
      return NextResponse.json({ error: "Informe um CEP válido." }, { status: 400 });
    }
    updates.destinationCep = cepDigits || null;
  }

  const addressStreet = asOptionalString(b.addressStreet);
  if (addressStreet !== undefined) updates.addressStreet = addressStreet;

  const addressNumber = asOptionalString(b.addressNumber);
  if (addressNumber !== undefined) {
    if (addressNumber && addressNumber.length > ADDRESS_NUMBER_MAX_LENGTH) {
      return NextResponse.json(
        { error: `Número: no máximo ${ADDRESS_NUMBER_MAX_LENGTH} caracteres.` },
        { status: 400 }
      );
    }
    updates.addressNumber = addressNumber;
  }

  const addressComplement = asOptionalString(b.addressComplement);
  if (addressComplement !== undefined) {
    if (
      addressComplement &&
      addressComplement.length > ADDRESS_COMPLEMENT_MAX_LENGTH
    ) {
      return NextResponse.json(
        {
          error: `Complemento: no máximo ${ADDRESS_COMPLEMENT_MAX_LENGTH} caracteres.`,
        },
        { status: 400 }
      );
    }
    updates.addressComplement = addressComplement;
  }

  const addressNeighborhood = asOptionalString(b.addressNeighborhood);
  if (addressNeighborhood !== undefined) updates.addressNeighborhood = addressNeighborhood;

  const addressCity = asOptionalString(b.addressCity);
  if (addressCity !== undefined) updates.addressCity = addressCity;

  const addressState = asOptionalString(b.addressState);
  if (addressState !== undefined) {
    if (addressState && addressState.length !== 2) {
      return NextResponse.json({ error: "Informe a UF." }, { status: 400 });
    }
    updates.addressState = addressState ? addressState.toUpperCase() : null;
  }

  const internalNotes = asOptionalString(b.internalNotes);
  if (internalNotes !== undefined) {
    updates.internalNotes = internalNotes;
  }

  const deliveryNotes = asOptionalString(b.deliveryNotes);
  if (deliveryNotes !== undefined) {
    updates.deliveryNotes = deliveryNotes;
  }

  // Dados parciais continuam pendentes; só marca completo quando o mínimo da entrega está preenchido.
  if (isCustomerUpdate || "email" in b || "addressComplement" in b) {
    const current = await prisma.order.findUnique({
      where: { id },
      select: {
        orderSource: true,
        fulfillmentType: true,
        recipientName: true,
        email: true,
        phone: true,
        cpf: true,
        destinationCep: true,
        addressStreet: true,
        addressNumber: true,
        addressComplement: true,
        addressNeighborhood: true,
        addressCity: true,
        addressState: true,
      },
    });
    if (!current) {
      return NextResponse.json({ error: "Pedido não encontrado." }, { status: 404 });
    }

    const text = (key: keyof typeof current) => {
      if (key in updates) {
        const value = updates[key];
        return typeof value === "string" ? value : "";
      }
      const value = current[key];
      return typeof value === "string" ? value : "";
    };

    const complete =
      current.fulfillmentType === FulfillmentType.ARRANGED
        ? isCustomerNamePhoneComplete({
            name: text("recipientName"),
            phone: text("phone"),
          })
        : isCustomerContactAddressComplete({
            name: text("recipientName"),
            email: text("email"),
            phone: text("phone"),
            cpf: text("cpf"),
            destinationCep: text("destinationCep"),
            street: text("addressStreet"),
            number: text("addressNumber"),
            complement: text("addressComplement"),
            neighborhood: text("addressNeighborhood"),
            city: text("addressCity"),
            state: text("addressState"),
          });

    updates.customerDataStatus =
      current.orderSource === OrderSource.ADMIN_SALE
        ? complete
          ? CustomerDataStatus.COMPLETE
          : CustomerDataStatus.PENDING
        : CustomerDataStatus.COMPLETE;
  }

  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "Nenhum campo para atualizar." }, { status: 400 });
  }

  try {
    const order = await prisma.order.update({
      where: { id },
      data: updates,
    });
    return NextResponse.json(order);
  } catch (e) {
    console.error("[PATCH /api/admin/orders/:id]", e);
    return NextResponse.json({ error: "Pedido não encontrado ou erro ao atualizar." }, { status: 404 });
  }
}
