CREATE OR REPLACE FUNCTION public.settle_pix_payment(
  p_booking_id text,
  p_provider_payment_id text,
  p_status text,
  p_amount numeric,
  p_external_reference text,
  p_payment_type text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_booking public.bookings%rowtype;
  v_assigned integer;
BEGIN
  SELECT *
  INTO v_booking
  FROM public.bookings
  WHERE id = p_booking_id
  FOR UPDATE;

  IF NOT FOUND
    OR v_booking.provider_payment_id IS DISTINCT FROM p_provider_payment_id
    OR p_external_reference IS DISTINCT FROM p_booking_id
    OR v_booking.payment_amount IS DISTINCT FROM p_amount
  THEN
    RETURN false;
  END IF;

  IF p_status IN ('refunded', 'charged_back') THEN
    UPDATE public.bookings
    SET payment_status = 'refunded'
    WHERE id = p_booking_id;
    RETURN true;
  END IF;

  IF v_booking.payment_status = 'paid' THEN
    IF p_status = 'approved' AND v_booking.payment_confirmed_at IS NULL THEN
      UPDATE public.bookings
      SET payment_confirmed_at = now()
      WHERE id = p_booking_id;
    END IF;
    RETURN true;
  END IF;

  IF p_status IN ('rejected', 'cancelled') THEN
    UPDATE public.bookings
    SET payment_status = 'failed'
    WHERE id = p_booking_id;
    RETURN true;
  END IF;

  IF p_status IS DISTINCT FROM 'approved' THEN
    RETURN true;
  END IF;

  IF v_booking.payment_status <> 'pending'
    OR v_booking.payment_expires_at IS NULL
    OR v_booking.payment_expires_at <= now()
    OR p_payment_type IS NULL
    OR p_payment_type NOT IN ('pix', 'credit_card', 'debit_card')
    OR (v_booking.payment_method = 'pix' AND p_payment_type <> 'pix')
    OR (
      v_booking.payment_method = 'credit_card'
      AND p_payment_type NOT IN ('credit_card', 'debit_card')
    )
  THEN
    RETURN false;
  END IF;

  PERFORM 1
  FROM public.schedules
  WHERE client_slug = v_booking.client_slug
  FOR UPDATE;

  SELECT count(*)::integer
  INTO v_assigned
  FROM public.booking_seats
  WHERE booking_id = v_booking.id
    AND released_at IS NULL;

  IF v_assigned <> v_booking.passengers THEN
    RETURN false;
  END IF;

  UPDATE public.bookings
  SET payment_status = 'paid',
      payment_type = p_payment_type,
      payment_confirmed_at = now()
  WHERE id = p_booking_id;

  RETURN true;
END;
$function$;
