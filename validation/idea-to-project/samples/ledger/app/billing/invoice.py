"""Invoice totals."""
from app import config


def _subtotal(lines):
    return sum(quantity * price for quantity, price in lines)


def discount_amount(lines, percent):
    """What a percentage takes off the lines, before tax."""
    return round(_subtotal(lines) * percent / 100, config.ROUNDING)


def invoice_total(lines, discount=0):
    """Total for (quantity, unit price) lines, less the discount, including tax."""
    return round((_subtotal(lines) - discount) * (1 + config.TAX_RATE), config.ROUNDING)
