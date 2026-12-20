-- Where to deliver an office quotation: an optional map pin and directions in the customer's words.
-- Platform orders keep their pin on orders (dest_lat, dest_lng); the e-Office reads it from there.
alter table public.eoffice_quotes
  add column if not exists dest_lat double precision,
  add column if not exists dest_lng double precision,
  add column if not exists directions text;

do $$ begin
  alter table public.eoffice_quotes add constraint eoffice_quotes_pin_check check (
    (dest_lat is null and dest_lng is null)
    or (dest_lat between -90 and 90 and dest_lng between -180 and 180)
  );
exception when duplicate_object then null; end $$;

do $$ begin
  alter table public.eoffice_quotes add constraint eoffice_quotes_directions_len check (directions is null or char_length(directions) <= 400);
exception when duplicate_object then null; end $$;
