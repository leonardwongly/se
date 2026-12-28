"""HTTP-style handlers for the invoice API."""
import uuid

from app.billing import invoice_total
from app.billing.discounts import percent_off
from app.billing.invoice import discount_amount
from app.security import require_role, validate_customer_id


def new_request_id():
    return uuid.uuid4().hex[:8]


def handle_invoice(user, customer_id, lines, discount_code=None):
    """Entry point for POST /invoice."""
    require_role(user, "billing")
    validate_customer_id(customer_id)
    discount = discount_amount(lines, percent_off(discount_code)) if discount_code is not None else 0
    return {"customer": customer_id, "total": invoice_total(lines, discount), "discount": discount,
            "request_id": new_request_id()}
