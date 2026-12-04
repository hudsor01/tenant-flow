CREATE OR REPLACE FUNCTION public.calculate_maintenance_metrics(p_user_id uuid DEFAULT NULL::uuid, user_id uuid DEFAULT NULL::uuid, user_id_param uuid DEFAULT NULL::uuid, uid uuid DEFAULT NULL::uuid)
 RETURNS TABLE(total_cost bigint, avg_cost numeric, total_requests bigint, emergency_count bigint, high_priority_count bigint, normal_priority_count bigint, low_priority_count bigint, completed_count bigint, open_count bigint, in_progress_count bigint, avg_resolution_hours numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := COALESCE(p_user_id, user_id, user_id_param, uid);

  -- SECURITY: Verify caller owns the requested data
  IF v_user_id IS NOT NULL AND v_user_id != (SELECT auth.uid()) THEN
    RAISE EXCEPTION 'Access denied: cannot request data for another user';
  END IF;

  IF v_user_id IS NULL THEN
    RETURN QUERY SELECT
      0::bigint, 0::numeric, 0::bigint, 0::bigint, 0::bigint,
      0::bigint, 0::bigint, 0::bigint, 0::bigint, 0::bigint, 0::numeric;
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    COALESCE(SUM(COALESCE(mr.actual_cost, mr.estimated_cost, 0)), 0)::bigint AS total_cost,
    COALESCE(AVG(COALESCE(mr.actual_cost, mr.estimated_cost, 0)), 0)::numeric AS avg_cost,
    COUNT(*)::bigint AS total_requests,
    COUNT(*) FILTER (WHERE mr.priority = 'urgent')::bigint AS emergency_count,
    COUNT(*) FILTER (WHERE mr.priority = 'high')::bigint AS high_priority_count,
    COUNT(*) FILTER (WHERE mr.priority = 'normal')::bigint AS normal_priority_count,
    COUNT(*) FILTER (WHERE mr.priority = 'low')::bigint AS low_priority_count,
    COUNT(*) FILTER (WHERE mr.status = 'completed')::bigint AS completed_count,
    COUNT(*) FILTER (WHERE mr.status = 'open')::bigint AS open_count,
    COUNT(*) FILTER (WHERE mr.status = 'in_progress')::bigint AS in_progress_count,
    COALESCE(
      AVG(
        EXTRACT(EPOCH FROM (mr.completed_at - mr.created_at)) / 3600
      ) FILTER (WHERE mr.completed_at IS NOT NULL),
      0
    )::numeric AS avg_resolution_hours
  FROM maintenance_requests mr
  WHERE mr.owner_user_id = v_user_id;
END;
$function$

