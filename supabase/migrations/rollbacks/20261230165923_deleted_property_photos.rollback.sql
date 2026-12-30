-- Rolls back deleted_property_photos: a deleted property keeps its photos.
-- Photos already deleted do not come back.
select cron.unschedule('cleanup-deleted-property-photos');
drop function public.cleanup_deleted_property_photos();
