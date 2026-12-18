UPDATE public.bookings
SET mercadopago_fee_estimated_amount = NULL
WHERE mercadopago_fee_estimated_amount IS NOT NULL;

NOTIFY pgrst, 'reload schema';
