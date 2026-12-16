ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS mercadopago_fee_estimated_amount numeric;

UPDATE public.bookings
SET mercadopago_fee_estimated_amount = round(
  payment_amount::numeric
    * CASE
      WHEN payment_method = 'pix' AND payment_type = 'pix' THEN 0.009
      WHEN payment_method = 'credit_card' AND payment_type = 'credit_card' THEN 0.0498
    END,
  2
)
WHERE payment_status = 'paid'
  AND mercadopago_fee_amount IS NULL
  AND mercadopago_fee_estimated_amount IS NULL
  AND payment_amount IS NOT NULL
  AND payment_amount >= 0
  AND (
    (payment_method = 'pix' AND payment_type = 'pix')
    OR (payment_method = 'credit_card' AND payment_type = 'credit_card')
  );

NOTIFY pgrst, 'reload schema';
