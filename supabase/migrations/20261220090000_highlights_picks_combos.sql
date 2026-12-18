-- Highlights page: staff-chosen product picks per section, and ready-made combos.
-- A pick matches a listing by its name ("Bell pepper - Red") or by product family ("Tomato").
-- Picks that match nothing in stock are simply not shown, so items can be listed before they arrive.

create table if not exists public.highlight_picks (
  id uuid primary key default gen_random_uuid(),
  section text not null check (section in ('recommended', 'special')),
  match text not null check (char_length(btrim(match)) between 1 and 80),
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (section, match)
);

comment on table public.highlight_picks is 'Products shown in the Recommended and Special for you sliders on the Highlights page.';
comment on column public.highlight_picks.match is 'A listing name such as "Bell pepper - Red", or a product family name such as "Tomato" (its best-value option is shown).';

create table if not exists public.highlight_combos (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 60),
  description text check (description is null or char_length(description) <= 200),
  -- [{ "match": "Rice", "qty": 2 }, ...] in each product's own unit.
  items jsonb not null default '[]'::jsonb check (jsonb_typeof(items) = 'array'),
  position integer not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.highlight_combos is 'Ready-made baskets on the Highlights page. Items are matched like highlight_picks and priced at today''s prices.';

alter table public.highlight_picks enable row level security;
alter table public.highlight_combos enable row level security;
-- No policies: only the API (service role) reads and writes these tables.

insert into public.highlight_picks (section, match, position) values
  ('recommended', 'Rice', 1),
  ('recommended', 'Beans', 2),
  ('recommended', 'Wheat flour', 3),
  ('recommended', 'Maize flour', 4),
  ('recommended', 'Whole maize flour', 5),
  ('recommended', 'Green peas', 6),
  ('recommended', 'Onion', 7),
  ('recommended', 'Tomato', 8),
  ('recommended', 'Carrot', 9),
  ('recommended', 'Bell pepper', 10),
  ('recommended', 'African eggplant', 11),
  ('recommended', 'Eggplant', 12),
  ('recommended', 'Okra', 13),
  ('special', 'Broccoli', 1),
  ('special', 'Sweet melon', 2),
  ('special', 'Cauliflower', 3),
  ('special', 'Baby Spinach', 4),
  ('special', 'Butternut squash', 5),
  ('special', 'Fennel', 6),
  ('special', 'Green beans', 7),
  ('special', 'Zucchini', 8),
  ('special', 'Beetroot', 9),
  ('special', 'Cabbage - Red', 10),
  ('special', 'Bell pepper - Red', 11),
  ('special', 'Bell pepper - Yellow', 12)
on conflict (section, match) do nothing;

insert into public.highlight_combos (name, description, items, position)
select * from (values
  ('Family week basics', 'Staples for a week of home cooking.',
    '[{"match":"Rice","qty":5},{"match":"Beans","qty":2},{"match":"Wheat flour","qty":2},{"match":"Onion","qty":2},{"match":"Tomato","qty":2},{"match":"Cooking oil","qty":1}]'::jsonb, 1),
  ('Pilau night', 'Everything for a pot of pilau.',
    '[{"match":"Rice","qty":2},{"match":"Onion","qty":1},{"match":"Tomato","qty":1},{"match":"Garlic","qty":0.25},{"match":"Ginger","qty":0.25},{"match":"Cooking oil","qty":1}]'::jsonb, 2),
  ('Ugali and greens', 'Ugali with sukuma and a fresh tomato relish.',
    '[{"match":"Maize flour","qty":2},{"match":"Collard greens","qty":2},{"match":"Spinach","qty":2},{"match":"Tomato","qty":1},{"match":"Onion","qty":0.5}]'::jsonb, 3),
  ('Bean stew', 'A rich bean stew for four.',
    '[{"match":"Beans","qty":1},{"match":"Onion","qty":0.5},{"match":"Tomato","qty":1},{"match":"Carrot","qty":0.5},{"match":"Bell pepper","qty":0.25}]'::jsonb, 4),
  ('Chapati day', 'Soft chapati for the whole family.',
    '[{"match":"Wheat flour","qty":2},{"match":"Cooking oil","qty":1},{"match":"Salt","qty":1},{"match":"Sugar","qty":0.5}]'::jsonb, 5),
  ('Fresh salad bowl', 'Crisp and colourful.',
    '[{"match":"Cucumber","qty":2},{"match":"Tomato","qty":1},{"match":"Carrot","qty":0.5},{"match":"Lettuce","qty":1},{"match":"Bell pepper - Red","qty":0.25}]'::jsonb, 6),
  ('Roast vegetable tray', 'Colourful vegetables for roasting.',
    '[{"match":"Butternut squash","qty":1},{"match":"Zucchini","qty":0.5},{"match":"Broccoli","qty":0.5},{"match":"Beetroot","qty":0.5},{"match":"Bell pepper - Yellow","qty":0.25}]'::jsonb, 7)
) as seed(name, description, items, position)
where not exists (select 1 from public.highlight_combos);
