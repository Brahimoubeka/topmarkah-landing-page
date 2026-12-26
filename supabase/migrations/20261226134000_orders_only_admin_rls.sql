-- Safe, NON-DESTRUCTIVE migration: adds role-based access for orders-only admin
-- Does NOT delete any rows, tables, buckets, or storage objects.

BEGIN;

-- 1. Add `role` column to public.admins (existing admins default to 'admin')
ALTER TABLE public.admins
  ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'admin';

-- Ensure valid role values (idempotent)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'admins_role_check'
      AND conrelid = 'public.admins'::regclass
  ) THEN
    ALTER TABLE public.admins
      ADD CONSTRAINT admins_role_check CHECK (role IN ('admin', 'orders'));
  END IF;
END $$;

-- 2. Register topmarkahwomen@gmail.com in public.admins with role = 'orders'
--    (Only runs if that user exists in auth.users; does not delete anyone else)
INSERT INTO public.admins (id, email, role)
SELECT id, email, 'orders'
FROM auth.users
WHERE LOWER(email) = 'topmarkahwomen@gmail.com'
ON CONFLICT (id) DO UPDATE
  SET email = EXCLUDED.email,
      role = 'orders';

-- 3. Helper functions (SECURITY DEFINER, read-only)
CREATE OR REPLACE FUNCTION public.is_full_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admins
    WHERE id = auth.uid()
      AND role = 'admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_orders_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admins
    WHERE id = auth.uid()
      AND role IN ('admin', 'orders')
  );
$$;

-- 4. Update public.orders RLS policies
--    - Full admins: full access (SELECT, INSERT, UPDATE, DELETE)
--    - Orders-only admins: SELECT and UPDATE only (NO DELETE)
DROP POLICY IF EXISTS "Admins can manage orders" ON public.orders;
DROP POLICY IF EXISTS "Full admins can manage orders" ON public.orders;
DROP POLICY IF EXISTS "Orders admins can view orders" ON public.orders;
DROP POLICY IF EXISTS "Orders admins can update orders" ON public.orders;

CREATE POLICY "Full admins can manage orders"
  ON public.orders
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

CREATE POLICY "Orders admins can view orders"
  ON public.orders
  FOR SELECT
  USING (public.is_orders_admin());

CREATE POLICY "Orders admins can update orders"
  ON public.orders
  FOR UPDATE
  USING (public.is_orders_admin())
  WITH CHECK (public.is_orders_admin());

-- 5. Restrict all OTHER admin management policies to full admins ONLY
--    (Public SELECT policies remain completely untouched so the landing page keeps working!)

-- site_settings
DROP POLICY IF EXISTS "Admins can manage site settings" ON public.site_settings;
CREATE POLICY "Admins can manage site settings"
  ON public.site_settings
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- landing_sections
DROP POLICY IF EXISTS "Admins can manage landing sections" ON public.landing_sections;
CREATE POLICY "Admins can manage landing sections"
  ON public.landing_sections
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- delivery_companies
DROP POLICY IF EXISTS "Admins can manage delivery companies" ON public.delivery_companies;
CREATE POLICY "Admins can manage delivery companies"
  ON public.delivery_companies
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- wilayas (orders admins can read all wilayas for order history display, only full admins write)
DROP POLICY IF EXISTS "Admins can manage wilayas" ON public.wilayas;
DROP POLICY IF EXISTS "Orders admins can view wilayas" ON public.wilayas;
CREATE POLICY "Admins can manage wilayas"
  ON public.wilayas
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());
CREATE POLICY "Orders admins can view wilayas"
  ON public.wilayas
  FOR SELECT
  USING (public.is_orders_admin());

-- delivery_prices
DROP POLICY IF EXISTS "Admins can manage delivery prices" ON public.delivery_prices;
CREATE POLICY "Admins can manage delivery prices"
  ON public.delivery_prices
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- products
DROP POLICY IF EXISTS "Admins can manage products" ON public.products;
CREATE POLICY "Admins can manage products"
  ON public.products
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- product_media
DROP POLICY IF EXISTS "Admins can manage product media" ON public.product_media;
CREATE POLICY "Admins can manage product media"
  ON public.product_media
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- offers (orders admins can read all offers for order details, only full admins write/delete)
DROP POLICY IF EXISTS "Admins can manage offers" ON public.offers;
DROP POLICY IF EXISTS "Orders admins can view offers" ON public.offers;
CREATE POLICY "Admins can manage offers"
  ON public.offers
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());
CREATE POLICY "Orders admins can view offers"
  ON public.offers
  FOR SELECT
  USING (public.is_orders_admin());

-- testimonials
DROP POLICY IF EXISTS "Admins can manage testimonials" ON public.testimonials;
CREATE POLICY "Admins can manage testimonials"
  ON public.testimonials
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- faqs
DROP POLICY IF EXISTS "Admins can manage faqs" ON public.faqs;
CREATE POLICY "Admins can manage faqs"
  ON public.faqs
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

-- 6. Storage RLS policies (NO buckets or objects are deleted or modified!)
--    Only full admins can upload, update, or delete files in storage buckets.
--    "Public can view storage" remains untouched.
DROP POLICY IF EXISTS "Admins can manage storage" ON storage.objects;
DROP POLICY IF EXISTS "Admins can upload to products bucket" ON storage.objects;
DROP POLICY IF EXISTS "Admins can update products bucket objects" ON storage.objects;
DROP POLICY IF EXISTS "Admins can delete from products bucket" ON storage.objects;

CREATE POLICY "Admins can manage storage"
  ON storage.objects
  FOR ALL
  USING (public.is_full_admin())
  WITH CHECK (public.is_full_admin());

CREATE POLICY "Admins can upload to products bucket"
  ON storage.objects
  FOR INSERT
  WITH CHECK (bucket_id = 'products' AND public.is_full_admin());

CREATE POLICY "Admins can update products bucket objects"
  ON storage.objects
  FOR UPDATE
  USING (bucket_id = 'products' AND public.is_full_admin());

CREATE POLICY "Admins can delete from products bucket"
  ON storage.objects
  FOR DELETE
  USING (bucket_id = 'products' AND public.is_full_admin());

COMMIT;
