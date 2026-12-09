import base64
import json
import os
import re
import subprocess
import tempfile
import zlib
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def query_database(sql, read_only):
    token = os.environ["SUPABASE_ACCESS_TOKEN"].strip()
    project = os.environ["SUPABASE_PROJECT_REF"].strip()
    if not token or not re.fullmatch("[a-z0-9]{20}", project):
        raise SystemExit("Supabase configuration is incomplete.")
    request = Request(
        f"https://api.supabase.com/v1/projects/{project}/database/query",
        data=json.dumps({"query": sql, "read_only": read_only}).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
    )
    try:
        with urlopen(request, timeout=40) as response:
            return json.load(response)
    except HTTPError as error:
        raise SystemExit(f"Supabase SQL returned HTTP {error.code}.") from None
    except (URLError, ValueError):
        raise SystemExit("No readable Supabase SQL response.") from None


def report_private(payload):
    pem = base64.b64decode(os.environ["LEDGER_OUTPUT_KEY"], validate=True)
    if not pem.startswith(b"-----BEGIN PUBLIC KEY-----"):
        raise SystemExit("A public key is required for the private report.")
    compressed = zlib.compress(json.dumps(payload, separators=(",", ":")).encode())
    with tempfile.TemporaryDirectory() as tmp:
        key = Path(tmp, "public.pem")
        key.write_bytes(pem)
        encrypted = []
        for offset in range(0, len(compressed), 230):
            cipher = subprocess.run(
                ["openssl", "pkeyutl", "-encrypt", "-pubin", "-inkey", str(key),
                 "-pkeyopt", "rsa_padding_mode:oaep", "-pkeyopt", "rsa_oaep_md:sha256"],
                input=compressed[offset:offset + 230], capture_output=True, check=True,
            ).stdout
            encrypted.append(base64.b64encode(cipher).decode())
    print("::notice title=Encrypted customer ledger::" + ".".join(encrypted))


def customer_cte(match):
    if not re.fullmatch("[a-f0-9]{32}", match):
        raise SystemExit("A valid customer match digest is required.")
    return f"""
      WITH customer_matches AS (
        SELECT id, name, customer_code, phone, credit_balance,
               RIGHT(REGEXP_REPLACE(COALESCE(phone, ''), '[^0-9]', '', 'g'), 10) AS phone_key
        FROM public.customers
        WHERE MD5(LOWER(TRIM(COALESCE(NULLIF(customer_code, ''), id))) || '|'
                  || LOWER(TRIM(name))) = '{match}'
      ), customer AS (
        SELECT * FROM customer_matches WHERE (SELECT COUNT(*) FROM customer_matches) = 1
      )
    """


def ledger_report(match):
    return query_database(customer_cte(match) + """
      , customer_orders AS (
        SELECT o.id, o.order_id, o.customer_id, o.status, o.doc_type,
               o.total_amount, o.advance_payment, o.balance_amount, o.date,
               (o.customer_id = c.id) AS exact_id
        FROM public.orders o CROSS JOIN customer c
        WHERE o.customer_id = c.id OR (LENGTH(c.phone_key) = 10
          AND RIGHT(REGEXP_REPLACE(COALESCE(o.customer_phone, ''), '[^0-9]', '', 'g'), 10) = c.phone_key)
      ), customer_invoices AS (
        SELECT i.id, i.invoice_no, i.customer_id, i.status, i.date, i.order_id, i.order_ids,
               i.total, i.paid, i.previous_balance, i.discount,
               (i.customer_id = c.id) AS exact_id
        FROM public.invoices i CROSS JOIN customer c
        WHERE i.customer_id = c.id OR (LENGTH(c.phone_key) = 10
          AND RIGHT(REGEXP_REPLACE(COALESCE(i.customer_phone, ''), '[^0-9]', '', 'g'), 10) = c.phone_key)
          OR EXISTS (
            SELECT 1 FROM customer_orders o
            WHERE (i.order_id <> '' AND i.order_id IN (o.id, o.order_id))
               OR (o.id <> '' AND i.order_ids ? o.id)
               OR (o.order_id <> '' AND i.order_ids ? o.order_id)
          )
      ), customer_payments AS (
        SELECT p.id, p.ref_id, p.category, p.type, p.method,
               p.amount, p.balance_due, p.date, (p.customer_id = c.id) AS exact_id
        FROM public.payments p CROSS JOIN customer c
        WHERE p.customer_id = c.id OR (LENGTH(c.phone_key) = 10
          AND RIGHT(REGEXP_REPLACE(COALESCE(p.party_phone, ''), '[^0-9]', '', 'g'), 10) = c.phone_key)
      )
      SELECT
        (SELECT COUNT(*) FROM customer_matches) AS matches,
        (SELECT jsonb_build_object('id',c.id,'credit_balance',c.credit_balance) FROM customer c) AS customer,
        (SELECT COALESCE(jsonb_agg(o ORDER BY o.date), '[]'::jsonb) FROM customer_orders o) AS orders,
        (SELECT COALESCE(jsonb_agg(i ORDER BY i.date), '[]'::jsonb) FROM customer_invoices i) AS invoices,
        (SELECT COALESCE(jsonb_agg(p ORDER BY p.date), '[]'::jsonb) FROM customer_payments p) AS payments
    """, read_only=True)


def reconcile_paid_order_sql(customer_match, order_match):
    if not re.fullmatch("[a-f0-9]{32}", order_match):
        raise SystemExit("A valid order match digest is required.")
    return customer_cte(customer_match) + f"""
      , matching_order AS (
        SELECT o.*
        FROM public.orders o JOIN customer c ON c.id = o.customer_id
        WHERE MD5(LOWER(TRIM(o.order_id)) || '|'
                  || ROUND(o.balance_amount * 100)::bigint::text) = '{order_match}'
          AND LOWER(o.doc_type) = 'order' AND LOWER(o.status) = 'delivered'
          AND o.balance_amount > 0 AND o.total_amount - o.advance_payment = o.balance_amount
        FOR UPDATE OF o
      ), invoice_links AS (
        SELECT i.id, i.invoice_no, i.customer_id, i.total, i.previous_balance, i.paid, i.status
        FROM public.invoices i CROSS JOIN matching_order o
        WHERE i.order_id IN (o.id, o.order_id)
           OR i.order_ids ? o.id OR i.order_ids ? o.order_id
        FOR SHARE OF i
      ), reconciled AS (
        UPDATE public.orders o
        SET balance_amount = 0,
            advance_payment = o.total_amount,
            status_history = COALESCE(o.status_history, '[]'::jsonb) || jsonb_build_array(
              jsonb_build_object('status', o.status,
                'at', TO_CHAR(TIMEZONE('Asia/Karachi', NOW()), 'YYYY-MM-DD HH24:MI:SS'),
                'process', 'paid-invoice-reconciliation',
                'note', 'Balance reconciled with paid invoice ' || COALESCE(i.invoice_no, i.id),
                'previousBalance', o.balance_amount,
                'previousAdvance', o.advance_payment,
                'invoiceId', i.id)
            )
        FROM matching_order candidate CROSS JOIN invoice_links i
        WHERE o.id = candidate.id
          AND (SELECT COUNT(*) FROM matching_order) = 1
          AND (SELECT COUNT(*) FROM invoice_links) = 1
          AND i.customer_id = o.customer_id AND LOWER(i.status) = 'paid'
          AND i.paid >= i.total + COALESCE(i.previous_balance, 0)
        RETURNING o.order_id, o.balance_amount, i.invoice_no
      )
      SELECT (SELECT COUNT(*) FROM matching_order) AS matched_orders,
             (SELECT COUNT(*) FROM invoice_links) AS linked_invoices,
             (SELECT jsonb_agg(r) FROM reconciled r) AS updated
    """


if __name__ == "__main__":
    customer_match = os.environ["CUSTOMER_MATCH"].strip()
    if os.environ["LEDGER_OPERATION"] == "reconcile-paid-order":
        sql = reconcile_paid_order_sql(customer_match, os.environ["ORDER_MATCH"].strip())
        report_private(query_database(sql, read_only=False))
    else:
        report_private(ledger_report(customer_match))
