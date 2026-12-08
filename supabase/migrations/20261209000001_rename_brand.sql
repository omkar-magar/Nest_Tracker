-- Brand rename: YOLO Nest -> Nest Tracker, and the business contact number becomes a placeholder.
-- Only the properties' own details change; guest, enquiry and staff numbers are left alone.

update public.properties
   set name = replace(name, 'YOLO Nest', 'Nest Tracker'),
       phone = '0000000000';

update public.app_settings set value = '"https://nest-tracker-xi.vercel.app"'::jsonb
 where key = 'site_url' and value = '"https://yolonest.in"'::jsonb;

-- Messages written inside functions (approval, welcome, monthly report). Grants are kept.
do $$
declare f record;
begin
  for f in select oid from pg_proc
            where pronamespace = 'public'::regnamespace and prokind = 'f' and prosrc like '%YOLO Nest%'
  loop
    execute replace(pg_get_functiondef(f.oid), 'YOLO Nest', 'Nest Tracker');
  end loop;
end $$;
