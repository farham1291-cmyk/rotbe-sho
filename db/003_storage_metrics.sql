SET search_path = pendar, public;
CREATE FUNCTION storage_totals() RETURNS TABLE(count bigint,bytes bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pendar,pg_temp AS $$
 SELECT count(*),coalesce(sum(f.bytes),0) FROM files f WHERE is_role('admin')
$$;
REVOKE ALL ON FUNCTION storage_totals() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION storage_totals() TO pendar_app;
