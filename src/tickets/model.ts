export type TicketStatus = 'pending' | 'confirmed' | 'declined' | 'cancelled' | 'refunded';

export interface Ticket {
  id: string;
  eventId: string;
  userId: string | null;
  buyerEmail: string;
  code: string;
  status: TicketStatus;
  checkedIn: boolean;
  priceCents: number;
}

export const TICKET_COLUMNS = `id, event_id AS "eventId", user_id AS "userId", buyer_email AS "buyerEmail", code, status,
  checked_in AS "checkedIn", price_cents AS "priceCents"`;

export const TICKET_STATUS_LABEL: Record<TicketStatus, string> = {
  pending: 'pendente',
  confirmed: 'confirmado',
  declined: 'recusado',
  cancelled: 'cancelado',
  refunded: 'estornado',
};
