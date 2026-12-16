-- Floor plan: where each table sits in its area (percent of the area's plan, 0-100) and its shape.
-- Null position = not placed yet; the app lines such tables up in a grid.
alter table public.restaurant_tables
  add column pos_x numeric(5,2) check (pos_x between 0 and 100),
  add column pos_y numeric(5,2) check (pos_y between 0 and 100),
  add column shape text not null default 'square' check (shape in ('square', 'round'));
